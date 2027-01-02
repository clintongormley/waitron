import { pressClose } from "./testing/exactly-paid-fixture.js";
import { currentBusinessDay, resolveVenueClock } from "@waitron/reporting";
import { readDailySalesFigures } from "./daily-sales-figures.js";
import { listFreeItems } from "./free-items.js";
import { readTransactionReceipt } from "./transaction-receipt.js";
import { holdDiscount } from "./testing/bill-discounts.js";
import { reasonIdOf, COMP_BILL_REASON } from "./testing/cancel-line.js";
import { newDayCloseJob } from "./testing/day-close-job.js";
import { closeReopenedBill } from "./bill-reopen-close.js";
import { readBillEditState } from "./bill-editing.js";
import { moveSettledBillToCounter } from "./move-bill.js";
import { TORTE } from "./testing/venue-dessert.js";
import { cancelBillOnTill } from "./testing/cancel-bill.js";
import { reopenBill } from "./bill-reopen.js";
import { holderOf } from "./parties.js";
import { paySavedBillInCash, seedPendingCardPayment } from "./testing/bill-payment-fixture.js";
import { seedDepartmentReceipt } from "@waitron/db/testing/seed.js";
import { ticketItemsWithBill } from "./testing/ticket-items-with-bill.js";
import { seedPersons, setBuiltInRoleForTest } from "@waitron/identity/test/person-rows.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { finishTable, observedClosingBody } from "./testing/party-close-fixture.js";
import { abandonHeldOrder } from "./testing/order-writer-fixture.js";
import { placeOrder } from "./testing/order-writer-fixture.js";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { Hono } from "hono";
import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import {
  activityLog,
  billPayments,
  deviceProfiles,
  parties,
  devices,
  diningTables,
  tableMerges,
  floorResetTables,
  workingOrders,
  workingOrderLines,
  ticketItems,
  kitchenStations,
  sales,
  saleLines,
  withTransaction,
  withFoldedPersonChanges,
} from "@waitron/db";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedDeviceProfiles, seedWorkingOrder } from "@waitron/db/testing/seed.js";
import { hashPin, persons, setProfileAdmission, tillSessions } from "@waitron/identity";
import { CAPABILITY_FLAGS } from "@waitron/layouts";
import {
  createDepartment,
  createServiceZone,
  configureZone,
  recordOrderServiceContext,
  retargetOrderServiceContext,
  getOrderServiceContext,
  setProfileServiceScope,
  setDepartmentTransferSettings,
  setDepartmentSalePolicyField,
  setZoneSalePolicyOverride,
  departmentTransferRequests,
  departments,
  writePartyAllergy,
  replaceMenuWeek,
  replaceZoneClosedWeek,
  saveMenuPeriod,
} from "@waitron/venue-service";
import { createMenu } from "@waitron/menu";
import { verifactuRecords } from "@waitron/fiscal-verifactu";
import { orderWatchZones } from "./watch-zones.js";
import { issueUnpaidInvoice, priceForIssuance } from "./working-order-invoice.js";
import { parkOrder } from "./working-order-open.js";
import { settleIssuedOwingNothing } from "./till-sale.js";
import { settlePendingBillPayments } from "./bill-payments-loop.js";
import { takeBillPayment, takeReaderBillPayment } from "./testing/bill-payment-fixture.js";
import { closeParty, openParty } from "./testing/party-close-fixture.js";
import { mergeCheckedBills } from "./testing/bill-action-fixture.js";
import { takeIntoParty } from "./testing/move-bill-fixture.js";
import { numberBill } from "./testing/bill-identities.js";
import { VENUE_SERVICE } from "./modules.js";
import { FakePaymentProvider } from "@waitron/payments/src/testing/fake-provider.js";
import { requestCfg } from "./request-config.js";
import { DEVICE_COOKIE } from "./device-session.js";
import { mountTillApi } from "./till-api.js";
import { enrolDeviceForTest } from "./testing/enrol.js";
import { openTillSession } from "./testing/session-device.js";
import {
  setupPartyVenue,
  cashContribution,
  counterOrder,
  inTx,
  OPERATOR,
  seat,
  pricedInZone,
  type PartyVenue,
} from "./testing/party-venue.js";
import { standardAndDinner, todayRow } from "./testing/floor-today-venue.js";
import { catchUpZone } from "./floor-today-store.js";
import { markMoved, tableNeedsMoving } from "./floor-today-mark-moved.js";
import { splitOff } from "./floor-today-split-group.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  timeoutMs: 120_000,
});
let v: PartyVenue;
let app: Hono;
const logged: string[] = [];
let personId: string;
/** `personId`'s open session on `v.cfg`'s device, which a bill payment is taken under. */
let operator: { personId: string; sessionId: string };

async function login(profileId: string, operatorId = personId) {
  const d = await enrolDeviceForTest(suite.db, v.cfg, { name: randomUUID(), profileId });
  const response = await app.request("/api/session", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      cookie: `${DEVICE_COOKIE}=${d.deviceId}.${d.token}`,
    },
    body: JSON.stringify({ personId: operatorId, pin: "5555" }),
  });
  expect(response.status).toBe(200);
  return {
    cookie: `${response.headers.get("set-cookie")!.split(";")[0]!}; ${DEVICE_COOKIE}=${d.deviceId}.${d.token}`,
    deviceId: d.deviceId,
  };
}

async function ready(destination?: { departmentId: string; zoneId: string }) {
  const f = await withTransaction(suite.db, async (tx) => {
    const a = await createDepartment(tx, {
      name: randomUUID(),
    });
    const b =
      destination === undefined
        ? await createDepartment(tx, { name: randomUUID() })
        : { id: destination.departmentId };
    for (const department of [a, b])
      await seedDepartmentReceipt(tx, department.id, { operationDescription: "Restaurante" });
    const az = await createServiceZone(tx, { name: randomUUID(), departmentId: a.id });
    const hidden = await createServiceZone(tx, { name: randomUUID(), departmentId: a.id });
    const bz =
      destination === undefined
        ? await createServiceZone(tx, { name: randomUUID(), departmentId: b.id })
        : { id: destination.zoneId };
    const profiles = [];
    for (const [departmentId, zoneId] of [
      [a.id, az.id],
      [b.id, bz.id],
      [b.id, bz.id],
    ]) {
      const [p] = await seedDeviceProfiles(tx, {
        name: randomUUID(),
        formFactor: "pos",
        capabilities: [...CAPABILITY_FLAGS],
      });
      await setProfileServiceScope(tx, p!.id, {
        departmentId: departmentId!,
        allowedZoneIds: [zoneId!],
        startingZoneId: zoneId!,
      });
      profiles.push(p!.id);
    }
    await setDepartmentTransferSettings(tx, a.id, {
      receivingProfileId: null,
      destinationDepartmentIds: [b.id],
    });
    await setDepartmentTransferSettings(tx, b.id, {
      receivingProfileId: profiles[1]!,
      destinationDepartmentIds: [],
    });
    const tab = await seedWorkingOrder(tx, {
      source: "operator_script",
    });
    await recordOrderServiceContext(tx, tab!.id, az.id);
    return {
      a: a.id,
      b: b.id,
      az: az.id,
      bz: bz.id,
      hidden: hidden.id,
      tab: tab!.id,
      sourceProfile: profiles[0]!,
      deskProfile: profiles[1]!,
      otherProfile: profiles[2]!,
    };
  });
  return {
    ...f,
    source: await login(f.sourceProfile),
    desk: await login(f.deskProfile),
    other: await login(f.otherProfile),
  };
}

async function post(cookie: string, path: string, body: unknown = {}) {
  const response = await app.request(path, {
    method: "POST",
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify(await observedClosingBody(suite.db, path, body)),
  });
  const text = await response.text();
  return { status: response.status, body: text.startsWith("{") ? JSON.parse(text) : text };
}
async function whileReadingBody(
  cookie: string,
  path: string,
  body: unknown,
  change: () => Promise<unknown>,
) {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  let signal!: () => void;
  const reading = new Promise<void>((resolve) => {
    signal = resolve;
  });
  const stream = new ReadableStream<Uint8Array>(
    {
      start(value) {
        controller = value;
      },
      pull() {
        signal();
      },
    },
    { highWaterMark: 0 },
  );
  const request = new Request(`http://localhost${path}`, {
    method: "POST",
    headers: { cookie, "content-type": "application/json" },
    body: stream,
    duplex: "half",
  } as RequestInit);
  const response = app.request(request);
  await reading;
  try {
    await change();
  } finally {
    controller.enqueue(new TextEncoder().encode(JSON.stringify(body)));
    controller.close();
  }
  const result = await response;
  return { status: result.status, body: await result.json() };
}
const requestPath = (tab: string) => `/api/working-orders/${tab}/department-transfers`;
const resolutionPath = (id: string, action: string) => `/api/department-transfers/${id}/${action}`;
async function paidCounter(givenFree = false) {
  const f = await ready();
  await inTx(v, (tx) => setZoneSalePolicyOverride(tx, f.az, "orderStart", "counter"));
  if (givenFree) {
    f.tab = randomUUID();
    await parkOrder(v, v.cfg, {
      id: f.tab,
      zoneId: v.counter.zoneId,
      operatorId: personId,
      customItemConfirmation: { confirm: async () => null },
      lines: [
        { menuItemId: v.counterItem("Burger"), quantity: "1" },
        { custom: { name: "Cake", unitPriceGross: "8.00", takeawayRateBp: null }, quantity: "1" },
      ],
    });
  } else f.tab = await counterOrder(v, "Burger");
  await inTx(v, async (tx) => {
    await setProfileServiceScope(tx, f.otherProfile, {
      departmentId: f.a,
      allowedZoneIds: [f.hidden],
      startingZoneId: f.hidden,
    });
    await retargetOrderServiceContext(tx, f.tab, f.az);
    if (givenFree) {
      await tx
        .update(departments)
        .set({ name: "Lunch bar", estimatedMarginBp: 7000 })
        .where(eq(departments.id, f.a));
      await tx.update(departments).set({ estimatedMarginBp: 4000 }).where(eq(departments.id, f.b));
      const [dish] = (
        await tx.select().from(workingOrderLines).where(eq(workingOrderLines.workingOrderId, f.tab))
      ).filter((line) => line.offerDepartmentId === null);
      const giver = {
        staffId: personId,
        reasonId: { complaint: await reasonIdOf(tx, COMP_BILL_REASON) },
      };
      await holdDiscount(tx, giver, { lineId: dish!.id, action: "comp", percentBp: null });
      await holdDiscount(tx, giver, { workingOrderId: f.tab, percentBp: 10000, position: 2 });
    }
    await VENUE_SERVICE.writePartyAllergy(
      tx,
      { orderId: f.tab },
      { answer: "none", guests: [] },
      personId,
    );
  });
  const deps = { ...v, admission: testTradingAdmission() };
  if (givenFree) {
    const result = await pressClose({ db: v.db, app }, f.source.cookie, f.tab);
    expect(result.status, JSON.stringify(result.json)).toBe(200);
  } else await paySavedBillInCash(deps, v.cfg, operator, f.tab, "100.00");
  return f;
}

async function expectPaidServiceOnly(f: Awaited<ReturnType<typeof paidCounter>>, revision: number) {
  const bill = `/api/working-orders/${f.tab}`;
  expect(await get(f.desk.cookie, `${bill}/lines`)).toMatchObject({
    status: 200,
    body: { settled: true, lines: [{ name: "Burger" }] },
  });
  expect(await get(f.other.cookie, `${bill}/lines`)).toMatchObject({
    status: 403,
    body: { error: { code: "service_zone.not_allowed" } },
  });
  expect(await post(f.desk.cookie, `${bill}/reopen`, { expectedRevision: revision })).toMatchObject(
    {
      status: 403,
      body: { error: { code: "service_zone.not_allowed" } },
    },
  );
}

async function pending(f: Awaited<ReturnType<typeof ready>>) {
  const result = await post(f.source.cookie, requestPath(f.tab), { destinationDepartmentId: f.b });
  expect(result.status).toBe(200);
  expect(result.body).toMatchObject({
    tabId: f.tab,
    sourceDepartmentId: f.a,
    destinationDepartmentId: f.b,
    senderId: personId,
    status: "pending",
  });
  return result.body.id as string;
}
async function state(tab: string) {
  return withTransaction(suite.db, async (tx) => {
    const [row] = await tx.select().from(workingOrders).where(eq(workingOrders.id, tab));
    const requests = await tx
      .select()
      .from(departmentTransferRequests)
      .where(eq(departmentTransferRequests.tabId, tab));
    return { tab: row, requests, context: await getOrderServiceContext(tx, tab) };
  });
}

beforeAll(async () => {
  v = await setupPartyVenue(suite.db);
  const [p] = await seedPersons(suite.db, {
    displayName: "Transfer operator",
    pinHash: hashPin("5555"),
    role: "staff",
  });
  personId = p!.id;
  operator = {
    personId,
    sessionId: await openTillSession(suite.db, { deviceId: v.cfg.origin.deviceId, personId }),
  };
  app = new Hono();
  mountTillApi(
    app,
    {
      admission: testTradingAdmission(),
      db: suite.db,
      cfg: v.cfg,
      backend: v.backend,
      clock: v.clock,
      secureCookies: false,
      venueLocale: v.cfg.locale,
    },
    (_level, event) => logged.push(event),
  );
});

describe("department transfer till writes", () => {
  it("keeps a closed day's free dishes, bill discount, receipt and totals at the selling counter", async () => {
    const f = await paidCounter(true);
    const clock = await inTx(v, (tx) => resolveVenueClock(tx, v.cfg.nodeId));
    const businessDay = currentBusinessDay(clock);
    const witness = await v.table(randomUUID(), f.bz);
    await seat(v, witness);
    const job = newDayCloseJob(v, { at: new Date() });
    expect(await job.pass()).toBeNull();
    try {
      vi.setSystemTime(new Date(Date.now() + 2 * 86400000));
      expect(await job.pass(new Date())).toBeNull();
      expect(await inTx(v, (tx) => holderOf(tx, witness))).toBeNull();
      const [sale] = await v.db.select().from(sales).where(eq(sales.workingOrderId, f.tab));
      const reports = () =>
        inTx(v, async (tx) => ({
          free: await listFreeItems(tx, clock, {
            year: Number(businessDay.slice(0, 4)),
            period: { kind: "month", month: Number(businessDay.slice(5, 7)) },
          }),
          totals: await readDailySalesFigures(tx, {
            ...clock,
            businessDay,
            nodeIds: [v.cfg.nodeId],
          }),
          receipt: await readTransactionReceipt(v.backend, tx, v.cfg, sale!.id),
        }));
      const before = await reports();
      expect(before.free).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ department: "Lunch bar", item: "Cake", estimatedCost: "2.18" }),
          expect.objectContaining({ department: "Lunch bar", item: null }),
        ]),
      );
      const id = await pending(f);
      const accepted = await post(f.desk.cookie, resolutionPath(id, "accept"), {
        revision: (await state(f.tab)).tab!.revision,
        zoneId: f.bz,
        tableId: await v.table(randomUUID(), f.bz),
      });
      expect(accepted.body).toMatchObject({ status: "accepted" });
      expect(await reports()).toEqual(before);
    } finally {
      vi.useRealTimers();
    }
  });

  it("creates a request without moving responsibility and lets the source withdraw", async () => {
    const f = await ready();
    const id = await pending(f);
    expect((await state(f.tab)).context.zoneId).toBe(f.az);
    const withdrawal = await post(f.source.cookie, resolutionPath(id, "withdraw"));
    expect(withdrawal.status).toBe(200);
    expect(withdrawal.body).toMatchObject({
      id,
      status: "withdrawn",
      resolvedBy: personId,
      revision: 1,
    });
    expect((await state(f.tab)).context.zoneId).toBe(f.az);
  });
  it("lets the designated desk accept once and moves only future ownership", async () => {
    const f = await ready();
    const id = await pending(f);
    const accepted = await post(f.desk.cookie, resolutionPath(id, "accept"), {
      revision: 0,
      zoneId: f.bz,
      tableId: null,
    });
    expect(accepted.status).toBe(200);
    expect(accepted.body).toMatchObject({
      id,
      status: "accepted",
      destinationZoneId: f.bz,
      resolvedBy: personId,
    });
    expect((await state(f.tab)).context).toEqual({
      zoneId: f.bz,
      departmentId: f.b,
      serviceMode: "table_tab",
      tablePayFirst: false,
    });
    expect((await state(f.tab)).tab!.revision).toBe(1);
    const duplicate = await post(f.desk.cookie, resolutionPath(id, "accept"), {
      revision: 0,
      zoneId: f.bz,
      tableId: null,
    });
    expect(duplicate).toMatchObject({
      status: 409,
      body: { error: { code: "department_transfer.not_pending" } },
    });
  });
  it("records the receiver who confirms an incoming transfer into a closed zone", async () => {
    vi.setSystemTime(new Date("2026-10-05T23:45:00+02:00"));
    try {
      const f = await ready();
      const id = await pending(f);
      const [receiver] = await seedPersons(suite.db, {
        displayName: "Receiving waiter",
        pinHash: hashPin("5555"),
        role: "staff",
      });
      const desk = await login(f.deskProfile, receiver!.id);
      await withTransaction(suite.db, async (tx) => {
        const menu = await createMenu(tx, { name: "Dinner" });
        const period = await saveMenuPeriod(tx, f.b, {
          name: "Dinner",
          menuId: menu.id,
          staffMenuIds: [],
        });
        const weekdays = [0, 1, 2, 3, 4, 5, 6];
        await replaceMenuWeek(
          tx,
          f.b,
          weekdays.map((weekday) => ({
            weekday,
            slots: [{ periodId: period.id, startsAt: "21:00", endsAt: "01:00" }],
          })),
          new Date(),
          1,
        );
        await replaceZoneClosedWeek(
          tx,
          f.bz,
          weekdays.map((weekday) => ({
            weekday,
            ranges: [{ startsAt: "23:30", endsAt: "05:00" }],
          })),
          1,
          new Date(),
        );
      });
      const route = resolutionPath(id, "accept");
      const choice = { revision: 0, zoneId: f.bz };
      expect(await post(desk.cookie, route, choice)).toMatchObject({
        status: 409,
        body: { error: { code: "service_zone.closed" } },
      });
      expect(await post(desk.cookie, route, { ...choice, closedZoneId: f.bz })).toMatchObject({
        status: 200,
        body: { status: "accepted" },
      });
      expect(
        await suite.db
          .select({ personId: activityLog.personId })
          .from(activityLog)
          .where(
            and(
              eq(activityLog.kind, "zone.closed_action_confirmed"),
              eq(activityLog.subjectId, f.bz),
            ),
          ),
      ).toEqual([{ personId: receiver!.id }]);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each(["empty", "occupied", "joined", "held neighbour"])(
    "keeps the clearing mark through a transfer to a table (%s)",
    async (kind) => {
      const f = await ready();
      const tableId = await v.table(randomUUID(), f.bz);
      const joined = kind === "joined" || kind === "held neighbour";
      const marked = joined ? await v.table(randomUUID(), f.bz) : tableId;
      const seated =
        kind === "occupied" || kind === "held neighbour" ? await seat(v, marked) : null;
      const since = new Date().toISOString();
      await inTx(v, async (tx) => {
        if (joined) {
          const [group] = await tx
            .insert(tableMerges)
            .values({ zoneId: f.bz, seats: 8 })
            .returning();
          for (const id of [tableId, marked])
            await tx
              .update(diningTables)
              .set({ mergeId: group!.id, mergeBeforeX: 0, mergeBeforeY: 0, mergeBeforeRotation: 0 })
              .where(eq(diningTables.id, id));
        }
        await tx
          .update(diningTables)
          .set({ needsClearingSince: since })
          .where(eq(diningTables.id, marked));
      });
      const id = await pending(f);
      const preview = await post(f.desk.cookie, resolutionPath(id, "allergy-preview"), { tableId });
      expect(preview.body).toMatchObject({ billId: f.tab, tableId });
      const result = await post(f.desk.cookie, resolutionPath(id, "accept"), {
        revision: 0,
        zoneId: f.bz,
        tableId,
      });
      if (kind === "held neighbour") {
        expect(result.body).toMatchObject({ error: { code: "tab.already_open" } });
        expect((await state(f.tab)).requests).toMatchObject([{ id, status: "pending" }]);
      } else {
        expect(result.body).toMatchObject({ status: "accepted" });
        const party = (await state(f.tab)).tab!.partyId;
        expect(party).not.toBeNull();
        expect(await inTx(v, (tx) => holderOf(tx, tableId))).toBe(party);
        expect(await inTx(v, (tx) => holderOf(tx, marked))).toBe(party);
      }
      if (seated) expect(await inTx(v, (tx) => holderOf(tx, marked))).toBe(seated.partyId);
      const [row] = await suite.db.select().from(diningTables).where(eq(diningTables.id, marked));
      expect(row!.needsClearingSince).toBe(since);
    },
  );

  it("refuses seating before Mark moved and names the member with an outstanding delivery", async () => {
    const now = new Date("2026-10-10T12:00:00Z");
    const z = await standardAndDinner(
      v,
      now,
      [
        { key: "first", label: "Transfer 1" },
        { key: "second", label: "Transfer 2" },
        { key: "joined", label: "Transfer group", partKeys: ["first", "second"] },
      ],
      { standard: { joined: 10 }, dinner: { joined: 50 } },
    );
    const f = await ready(z.d);
    const [first, second] = [z.live("first"), z.live("second")];
    await inTx(v, (tx) =>
      splitOff(tx, v.cfg, [], now, {
        tableId: first,
        partIds: [second],
        seats: null,
        expectedParties: [],
      }),
    );
    const { partyId, revision } = await seat(v, second);
    await z.onto(z.d.dinner);
    await inTx(v, async (tx) => {
      await finishTable(tx, { partyId, expectedPartyRevision: revision, operatorId: OPERATOR });
      await catchUpZone(tx, [], f.bz, now);
    });
    expect(await inTx(v, (tx) => tableNeedsMoving(tx, first))).toBe(true);

    const id = await pending(f);
    expect(
      await post(f.desk.cookie, resolutionPath(id, "accept"), {
        revision: 0,
        zoneId: f.bz,
        tableId: second,
      }),
    ).toMatchObject({ status: 409, body: { error: { code: "table.needs_moving" } } });
    expect((await state(f.tab)).requests).toMatchObject([{ id, status: "pending" }]);
    await inTx(v, (tx) =>
      tx.update(workingOrders).set({ deliveryTableId: second }).where(eq(workingOrders.id, f.tab)),
    );
    expect((await state(f.tab)).tab).toMatchObject({ status: "open", deliveryTableId: second });
    const before = await todayRow(v, first);
    const resetRows = () =>
      inTx(v, (tx) => tx.select().from(floorResetTables).where(eq(floorResetTables.zoneId, f.bz)));
    const marked = await resetRows();
    await expect(inTx(v, (tx) => markMoved(tx, [], first, now))).rejects.toMatchObject({
      code: "table.open_delivery_order",
      params: { tableId: second },
    });
    expect(await todayRow(v, first)).toEqual(before);
    expect(await resetRows()).toEqual(marked);
  });
  it("keeps a sent takeaway order takeaway when a department selling only eaten here accepts it (A1522)", async () => {
    const f = await ready();
    await withTransaction(suite.db, async (tx) => {
      await setDepartmentSalePolicyField(tx, f.b, "dining", "eat_in");
      await setZoneSalePolicyOverride(tx, f.bz, "orderStart", "counter");
      await tx.update(workingOrders).set({ dining: "takeaway" }).where(eq(workingOrders.id, f.tab));
      await tx.insert(workingOrderLines).values({
        workingOrderId: f.tab,
        lineNo: 1,
        name: "Croquettes",
        descriptions: { "es-ES": "Croquettes" },
        quantity: 1000,
        unitPriceGross: 600,
        lineTotal: 600,
        sentAt: "2026-11-14T12:00:00.000Z",
      });
    });
    const id = await pending(f);
    const accepted = await post(f.desk.cookie, resolutionPath(id, "accept"), {
      revision: 0,
      zoneId: f.bz,
      tableId: null,
    });
    expect(accepted.status).toBe(200);
    const after = await state(f.tab);
    expect(after.context).toMatchObject({ departmentId: f.b, serviceMode: "prepay" });
    expect(after.tab!.dining).toBe("takeaway");
  });
  it.each([
    ["table", "table_tab"],
    ["counter", "prepay"],
  ] as const)(
    "keeps an unsent eaten-in order eaten in when a takeaway-only department accepts it at a %s",
    async (orderStart, serviceMode) => {
      const f = await ready();
      await withTransaction(suite.db, async (tx) => {
        await setDepartmentSalePolicyField(tx, f.b, "dining", "takeaway");
        await setZoneSalePolicyOverride(tx, f.bz, "orderStart", orderStart);
        await tx.update(workingOrders).set({ dining: "eat_in" }).where(eq(workingOrders.id, f.tab));
        await tx.insert(workingOrderLines).values({
          workingOrderId: f.tab,
          lineNo: 1,
          name: "Croquettes",
          descriptions: { "es-ES": "Croquettes" },
          quantity: 1000,
          unitPriceGross: 600,
          lineTotal: 600,
        });
      });
      const tableId = orderStart === "table" ? await v.table(randomUUID(), f.bz) : null;
      const id = await pending(f);
      const accepted = await post(f.desk.cookie, resolutionPath(id, "accept"), {
        revision: 0,
        zoneId: f.bz,
        tableId,
      });
      expect(accepted.status).toBe(200);
      const after = await state(f.tab);
      expect(after.context).toMatchObject({ departmentId: f.b, serviceMode });
      expect(after.tab).toMatchObject({ dining: "eat_in", deliveryTableId: null });
      if (tableId !== null) {
        const partyId = await inTx(v, (tx) => holderOf(tx, tableId));
        expect(partyId).not.toBeNull();
        expect(after.tab).toMatchObject({ partyId, billNumber: 1, revision: 1 });
      }
    },
  );
  it("declines with the receiver's reason while keeping source responsibility", async () => {
    const f = await ready();
    const id = await pending(f);
    const result = await post(f.desk.cookie, resolutionPath(id, "decline"), {
      reason: "  Desk closing  ",
    });
    expect(result).toMatchObject({
      status: 200,
      body: { id, status: "declined", reason: "Desk closing", resolvedBy: personId },
    });
    expect((await state(f.tab)).context.zoneId).toBe(f.az);
  });
  it("refuses a source zone outside the sender profile", async () => {
    const f = await ready();
    await withTransaction(suite.db, (tx) => retargetOrderServiceContext(tx, f.tab, f.hidden));
    const result = await post(f.source.cookie, requestPath(f.tab), {
      destinationDepartmentId: f.b,
    });
    expect(result).toMatchObject({
      status: 403,
      body: { error: { code: "service_zone.not_allowed" } },
    });
    expect((await state(f.tab)).requests).toEqual([]);
  });
  for (const action of ["accept", "decline"] as const)
    it(`refuses ${action} from an undesignated profile in the destination`, async () => {
      const f = await ready();
      const id = await pending(f);
      const result = await post(
        f.other.cookie,
        resolutionPath(id, action),
        action === "accept" ? { revision: 0, zoneId: f.bz, tableId: null } : { reason: "No" },
      );
      expect(result).toMatchObject({
        status: 403,
        body: { error: { code: "department_transfer.not_allowed" } },
      });
      expect((await state(f.tab)).requests[0]!.status).toBe("pending");
    });
  it("refuses withdrawal from the receiving department", async () => {
    const f = await ready();
    const id = await pending(f);
    expect(await post(f.desk.cookie, resolutionPath(id, "withdraw"))).toMatchObject({
      status: 403,
      body: { error: { code: "department_transfer.not_allowed" } },
    });
    expect((await state(f.tab)).requests[0]!.status).toBe("pending");
  });
  for (const action of ["request", "withdraw", "accept", "allergy-preview", "decline"] as const)
    it(`refuses ${action} without the take-orders profile action`, async () => {
      const f = await ready();
      const id = action === "request" ? null : await pending(f);
      const actor = action === "request" || action === "withdraw" ? f.source : f.desk;
      await suite.db
        .update(deviceProfiles)
        .set({ capabilities: CAPABILITY_FLAGS.filter((x) => x !== "take-orders") })
        .where(
          eq(
            deviceProfiles.id,
            action === "request" || action === "withdraw" ? f.sourceProfile : f.deskProfile,
          ),
        );
      const result = await post(
        actor.cookie,
        action === "request" ? requestPath(f.tab) : resolutionPath(id!, action),
        action === "request"
          ? { destinationDepartmentId: f.b }
          : action === "accept"
            ? { revision: 0, zoneId: f.bz, tableId: null }
            : { reason: "No" },
      );
      expect(result).toMatchObject({
        status: 403,
        body: { error: { code: "device.forbidden_action", params: { action: "take-orders" } } },
      });
      expect((await state(f.tab)).requests).toHaveLength(action === "request" ? 0 : 1);
      if (id !== null) expect((await state(f.tab)).requests[0]!.status).toBe("pending");
    });
  it("refuses a suspended operator and a revoked device", async () => {
    const f = await ready();
    await suite.db
      .update(persons)
      .set(withFoldedPersonChanges({ status: "suspended" }))
      .where(eq(persons.id, personId));
    try {
      expect(
        await post(f.source.cookie, requestPath(f.tab), { destinationDepartmentId: f.b }),
      ).toMatchObject({ status: 403, body: { error: { code: "person.suspended" } } });
    } finally {
      await suite.db
        .update(persons)
        .set(withFoldedPersonChanges({ status: "active" }))
        .where(eq(persons.id, personId));
    }
    await suite.db.update(devices).set({ active: false }).where(eq(devices.id, f.source.deviceId));
    expect(
      await post(f.source.cookie, requestPath(f.tab), { destinationDepartmentId: f.b }),
    ).toMatchObject({ status: 401, body: { error: { code: "device.unauthorized" } } });
    expect((await state(f.tab)).requests).toEqual([]);
  });
  it("refuses every write without a session", async () => {
    const f = await ready();
    for (const path of [
      requestPath(f.tab),
      ...["withdraw", "accept", "decline"].map((action) => resolutionPath(randomUUID(), action)),
    ])
      expect(await post("", path)).toMatchObject({
        status: 401,
        body: { error: { code: "session.required" } },
      });
  });
  it("refuses stale acceptance and a payment started after the request", async () => {
    const f = await ready();
    const id = await pending(f);
    await suite.db.update(workingOrders).set({ revision: 1 }).where(eq(workingOrders.id, f.tab));
    expect(
      await post(f.desk.cookie, resolutionPath(id, "accept"), {
        revision: 0,
        zoneId: f.bz,
        tableId: null,
      }),
    ).toMatchObject({ status: 409, body: { error: { code: "working_order.out_of_date" } } });
    await seedPendingCardPayment(suite.db, f.tab);
    expect(
      await post(f.desk.cookie, resolutionPath(id, "accept"), {
        revision: 1,
        zoneId: f.bz,
        tableId: null,
      }),
    ).toMatchObject({ status: 409, body: { error: { code: "order.payment_in_flight" } } });
    expect((await state(f.tab)).context.zoneId).toBe(f.az);
    expect((await state(f.tab)).requests[0]!.status).toBe("pending");
  });
  it("accepts exactly once when two authenticated receiving devices race", async () => {
    const f = await ready();
    const second = await login(f.deskProfile);
    const id = await pending(f);
    const results = await Promise.all(
      [f.desk, second].map((actor) =>
        post(actor.cookie, resolutionPath(id, "accept"), {
          revision: 0,
          zoneId: f.bz,
          tableId: null,
        }),
      ),
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(results.find((r) => r.status === 409)!.body.error.code).toBe(
      "department_transfer.not_pending",
    );
    expect((await state(f.tab)).tab!.revision).toBe(1);
    expect((await state(f.tab)).requests[0]!.status).toBe("accepted");
  });
  it("refuses a receiving zone outside the designated profile", async () => {
    const f = await ready();
    const id = await pending(f);
    expect(
      await post(f.desk.cookie, resolutionPath(id, "accept"), {
        revision: 0,
        zoneId: f.az,
        tableId: null,
      }),
    ).toMatchObject({ status: 403, body: { error: { code: "service_zone.not_allowed" } } });
    expect((await state(f.tab)).requests[0]!.status).toBe("pending");
  });
  for (const value of [null, [], 4, "", "bad-id"])
    it(`refuses malformed destination ${JSON.stringify(value)}`, async () => {
      const f = await ready();
      expect(
        await post(f.source.cookie, requestPath(f.tab), { destinationDepartmentId: value }),
      ).toMatchObject({
        status: 400,
        body: {
          error: {
            code: "management.request_invalid",
            params: { field: "destinationDepartmentId" },
          },
        },
      });
      expect((await state(f.tab)).requests).toEqual([]);
    });
  for (const revision of [null, "0", -1, 0.5])
    it(`refuses malformed revision ${JSON.stringify(revision)}`, async () => {
      const f = await ready();
      const id = await pending(f);
      expect(
        await post(f.desk.cookie, resolutionPath(id, "accept"), {
          revision,
          zoneId: f.bz,
          tableId: null,
        }),
      ).toMatchObject({
        status: 400,
        body: { error: { code: "management.request_invalid", params: { field: "revision" } } },
      });
      expect((await state(f.tab)).requests[0]!.status).toBe("pending");
    });
  it("declines without a reason", async () => {
    const f = await ready();
    const id = await pending(f);
    expect(await post(f.desk.cookie, resolutionPath(id, "decline"), {})).toMatchObject({
      status: 200,
      body: { id, status: "declined", reason: null },
    });
  });
  it("refuses a non-text decline reason", async () => {
    const f = await ready();
    const id = await pending(f);
    expect(
      await post(f.desk.cookie, resolutionPath(id, "decline"), { reason: null }),
    ).toMatchObject({
      status: 400,
      body: { error: { code: "management.request_invalid", params: { field: "reason" } } },
    });
    expect((await state(f.tab)).requests[0]!.status).toBe("pending");
  });
  it("refuses a malformed request id and missing request", async () => {
    const f = await ready();
    expect(await post(f.source.cookie, resolutionPath("not-an-id", "withdraw"))).toMatchObject({
      status: 400,
      body: { error: { code: "management.request_invalid", params: { field: "requestId" } } },
    });
    expect(await post(f.source.cookie, resolutionPath(randomUUID(), "withdraw"))).toMatchObject({
      status: 404,
      body: { error: { code: "department_transfer.not_found" } },
    });
  });

  it("refuses a person excluded from the receiving profile after signing in", async () => {
    const f = await ready();
    const id = await pending(f);
    await withTransaction(suite.db, (tx) =>
      setProfileAdmission(tx, f.deskProfile, { admittedStaffRoleIds: [] }),
    );
    expect(
      await post(f.desk.cookie, resolutionPath(id, "accept"), {
        revision: 0,
        zoneId: f.bz,
        tableId: null,
      }),
    ).toMatchObject({ status: 403, body: { error: { code: "device_profile.not_admitted" } } });
    expect((await state(f.tab)).requests[0]!.status).toBe("pending");
  });

  it("refuses withdrawal outside the sender zone", async () => {
    const f = await ready();
    const id = await pending(f);
    await withTransaction(suite.db, (tx) => retargetOrderServiceContext(tx, f.tab, f.hidden));
    expect(await post(f.source.cookie, resolutionPath(id, "withdraw"))).toMatchObject({
      status: 403,
      body: { error: { code: "service_zone.not_allowed" } },
    });
    expect((await state(f.tab)).requests[0]!.status).toBe("pending");
  });

  it("keeps the request pending if the table was taken off today's floor", async () => {
    const f = await ready();
    const tableId = await v.table(randomUUID(), f.bz);
    const id = await pending(f);
    await inTx(v, (tx) =>
      tx.update(diningTables).set({ takenOff: true }).where(eq(diningTables.id, tableId)),
    );
    const before = await state(f.tab);
    const result = await post(f.desk.cookie, resolutionPath(id, "accept"), {
      revision: 0,
      zoneId: f.bz,
      tableId,
    });
    expect(result.body).toMatchObject({ error: { code: "table.taken_off" } });
    expect(await state(f.tab)).toEqual(before);
    expect(await inTx(v, (tx) => holderOf(tx, tableId))).toBeNull();
  });

  it.each([false, true])(
    "seats a paid Counter bill without changing the sale (occupied %s)",
    async (occupied) => {
      const f = await paidCounter();
      const tableId = await v.table(randomUUID(), f.bz);
      const seated = occupied ? await seat(v, tableId) : null;
      const id = await pending(f);
      const before = await state(f.tab);
      expect(before.tab).toMatchObject({ status: "settled", allergyAnswer: "none" });
      if (!occupied) {
        expect(
          await post(f.desk.cookie, resolutionPath(id, "accept"), {
            revision: before.tab!.revision,
            zoneId: f.bz,
            tableId: null,
          }),
        ).toMatchObject({
          status: 400,
          body: {
            error: { code: "department_transfer.table_required", params: { field: "tableId" } },
          },
        });
        expect(await state(f.tab)).toEqual(before);
      }
      const history = async () => ({
        payments: await suite.db
          .select()
          .from(billPayments)
          .where(eq(billPayments.workingOrderId, f.tab)),
        sales: await suite.db.select().from(sales).where(eq(sales.workingOrderId, f.tab)),
        filed: await suite.db.select().from(verifactuRecords),
      });
      const saved = await history();
      expect(saved.payments).toHaveLength(1);
      expect(saved.sales).toHaveLength(1);
      expect(saved.filed.length).toBeGreaterThan(0);
      const detail = await get(f.desk.cookie, `/api/department-transfers/${id}`);
      expect(detail.body).toMatchObject({ tab: { id: f.tab, status: "settled" } });
      const preview = await post(f.desk.cookie, resolutionPath(id, "allergy-preview"), { tableId });
      expect(preview.body).toMatchObject({ billId: f.tab, partyId: seated?.partyId ?? null });
      const result = await post(f.desk.cookie, resolutionPath(id, "accept"), {
        revision: before.tab!.revision,
        zoneId: f.bz,
        tableId,
      });
      expect(result.body).toMatchObject({ status: "accepted" });
      const partyId = await inTx(v, (tx) => holderOf(tx, tableId));
      expect(partyId).not.toBeNull();
      if (seated) expect(partyId).toBe(seated.partyId);
      else
        expect(await inTx(v, (tx) => VENUE_SERVICE.readPartyAllergy(tx, partyId!))).toMatchObject({
          answer: "none",
        });
      expect(await state(f.tab)).toMatchObject({
        context: before.context,
        tab: {
          status: "settled",
          revision: before.tab!.revision,
          partyId,
          billNumber: occupied ? 2 : 1,
          allergyAnswer: null,
        },
      });
      await expectPaidServiceOnly(f, before.tab!.revision);
      const seatedBill = await state(f.tab);
      expect(await post(f.source.cookie, `/api/orders/${f.tab}/collect`)).toMatchObject({
        status: 409,
        body: { error: { code: "working_order.not_settled" } },
      });
      expect(await state(f.tab)).toEqual(seatedBill);
      if (!occupied) {
        const party = `/api/parties/${partyId}`;
        const revision = async () =>
          (await suite.db.select().from(parties).where(eq(parties.id, partyId!)))[0]!.revision;
        expect((await get(f.desk.cookie, `${party}/bills`)).body).toMatchObject([
          { workingOrderId: f.tab, status: "settled", outstanding: "0.00" },
        ]);
        const lines = await get(f.desk.cookie, `/api/working-orders/${f.tab}/lines`);
        const served = await post(f.desk.cookie, `${party}/served`, {
          submissionId: randomUUID(),
          expectedPartyRevision: await revision(),
          items: [{ lineId: lines.body.lines[0].id, quantity: "1" }],
        });
        expect(served.status, JSON.stringify(served.body)).toBe(200);
        const finished = await post(f.desk.cookie, `${party}/finish`, {
          expectedPartyRevision: await revision(),
        });
        expect(finished.body).toMatchObject({ state: "closed" });
      }
      expect(await history()).toEqual(saved);
    },
  );
  it("withdraws the pending request when the counter hands over the paid food", async () => {
    const f = await paidCounter();
    const id = await pending(f);
    expect((await post(f.source.cookie, `/api/orders/${f.tab}/collect`)).status).toBe(200);
    expect((await state(f.tab)).requests).toMatchObject([{ id, status: "withdrawn" }]);
  });

  it("withdraws a paid request on reopening before the receiving till can move the sale", async () => {
    const f = await paidCounter();
    const id = await pending(f);
    const revision = (await state(f.tab)).tab!.revision;
    await inTx(v, (tx) =>
      reopenBill(tx, { ...v, admission: testTradingAdmission() }, v.cfg, f.tab, revision, operator),
    );
    const reopened = await state(f.tab);
    const accepted = await post(f.desk.cookie, resolutionPath(id, "accept"), {
      revision: reopened.tab!.revision,
      zoneId: f.bz,
      tableId: null,
    });
    expect(reopened.requests[0]?.status).toBe("withdrawn");
    expect((await get(f.source.cookie, requestPath(f.tab))).body.requests).toMatchObject([
      { id, status: "withdrawn" },
    ]);
    expect((await get(f.desk.cookie, "/api/department-transfers/incoming")).body).toMatchObject({
      receiving: true,
      requests: [],
    });
    expect(accepted.body).toMatchObject({ error: { code: "department_transfer.not_pending" } });
    expect((await state(f.tab)).tab!.departmentId).toBe(f.a);
    const next = await pending(f);
    const result = await post(f.desk.cookie, resolutionPath(next, "accept"), {
      revision: reopened.tab!.revision,
      zoneId: f.bz,
    });
    expect(result.body).toMatchObject({
      error: { code: "department_transfer.structure_unsupported" },
    });
    expect((await state(f.tab)).tab!.departmentId).toBe(f.a);
  });

  it("only tells the source and designated desk where an accepted order went", async () => {
    const f = await paidCounter();
    const id = await pending(f);
    const tableLabel = "Garden";
    const accepted = await post(f.desk.cookie, resolutionPath(id, "accept"), {
      revision: (await state(f.tab)).tab!.revision,
      zoneId: f.bz,
      tableId: await v.table(tableLabel, f.bz),
    });
    expect(accepted.body).toMatchObject({ status: "accepted" });
    const decline = resolutionPath(id, "decline");
    for (const result of [
      await post(f.other.cookie, decline),
      await post(f.desk.cookie, resolutionPath(id, "withdraw")),
    ]) {
      expect(result.status).toBe(403);
      expect(result.body.error).toEqual({ code: "department_transfer.not_allowed", params: {} });
    }
    const answer = {
      status: 409,
      body: {
        error: {
          code: "department_transfer.not_pending",
          params: { requestId: id, outcome: "accepted", tableLabel },
        },
      },
    };
    expect(await post(f.source.cookie, resolutionPath(id, "withdraw"))).toMatchObject(answer);
    expect(await post(f.desk.cookie, decline)).toMatchObject(answer);
  });

  it("returns to ordinary pickup after leaving a paid transfer's table", async () => {
    const f = await paidCounter();
    await inTx(v, (tx) =>
      createServiceZone(tx, { name: randomUUID(), departmentId: f.b, orderStart: "counter" }),
    );
    const id = await pending(f);
    const tableId = await v.table(randomUUID(), f.bz);
    const accepted = await post(f.desk.cookie, resolutionPath(id, "accept"), {
      revision: (await state(f.tab)).tab!.revision,
      zoneId: f.bz,
      tableId,
    });
    expect(accepted.body).toMatchObject({ status: "accepted" });
    const partyId = (await state(f.tab)).tab!.partyId!;
    await inTx(v, async (tx) =>
      moveSettledBillToCounter(
        tx,
        v.cfg,
        f.tab,
        { partyId },
        await readBillEditState(tx, f.tab),
        personId,
      ),
    );
    const { tab } = await state(f.tab);
    expect(tab).toMatchObject({ departmentId: f.a, partyId: null });
    expect(await inTx(v, async (tx) => (await orderWatchZones(tx, [tab!])).get(f.tab))).toBe(f.az);
    expect((await get(f.source.cookie, requestPath(f.tab))).body.requests[0]).toMatchObject({
      currentDepartmentId: f.a,
    });
  });

  it.each([false, true])(
    "uses the first counter in the department at payment after an unpaid transfer (moved again %s)",
    async (moved) => {
      const f = await ready();
      const counter = await inTx(v, (tx) =>
        createServiceZone(tx, { name: randomUUID(), departmentId: f.b, orderStart: "counter" }),
      );
      f.tab = await counterOrder(v, "Burger");
      await inTx(v, (tx) => retargetOrderServiceContext(tx, f.tab, f.az));
      if (moved)
        await inTx(v, (tx) => setZoneSalePolicyOverride(tx, f.bz, "orderStart", "counter"));
      const id = await pending(f);
      const accepted = await post(f.desk.cookie, resolutionPath(id, "accept"), {
        revision: (await state(f.tab)).tab!.revision,
        zoneId: f.bz,
        tableId: null,
      });
      expect(accepted.status).toBe(200);
      const pickup = moved
        ? await inTx(v, async (tx) => {
            await retargetOrderServiceContext(tx, f.tab, f.az);
            return createServiceZone(tx, {
              name: randomUUID(),
              departmentId: f.a,
              orderStart: "counter",
            });
          })
        : counter;
      await paySavedBillInCash(
        { ...v, admission: testTradingAdmission() },
        v.cfg,
        operator,
        f.tab,
        "100.00",
      );
      const { tab } = await state(f.tab);
      expect(tab).toMatchObject({
        status: "settled",
        serviceMode: "table_tab",
        zoneId: moved ? f.az : f.bz,
        departmentId: moved ? f.a : f.b,
      });
      expect(await inTx(v, async (tx) => (await orderWatchZones(tx, [tab!])).get(f.tab))).toBe(
        pickup.id,
      );
    },
  );

  it("keeps pickup at the final counter when a discount settles a part-paid transfer", async () => {
    const f = await ready();
    f.tab = await counterOrder(v, "Burger");
    await inTx(v, async (tx) => {
      await retargetOrderServiceContext(tx, f.tab, f.az);
      await setZoneSalePolicyOverride(tx, f.bz, "orderStart", "counter");
      await setZoneSalePolicyOverride(tx, f.az, "orderStart", "counter");
    });
    await cashContribution(v, f.tab, "6.00");
    const id = await pending(f);
    const accepted = await post(f.desk.cookie, resolutionPath(id, "accept"), {
      revision: (await state(f.tab)).tab!.revision,
      zoneId: f.bz,
    });
    expect(accepted.status).toBe(200);
    await inTx(v, async (tx) => {
      await retargetOrderServiceContext(tx, f.tab, f.az);
      await holdDiscount(
        tx,
        { staffId: personId, reasonId: { complaint: await reasonIdOf(tx, COMP_BILL_REASON) } },
        { workingOrderId: f.tab, percentBp: 5000 },
      );
    });
    const closed = await pressClose({ db: v.db, app }, f.source.cookie, f.tab);
    expect(closed.status).toBe(200);
    const { tab } = await state(f.tab);
    expect(await inTx(v, async (tx) => (await orderWatchZones(tx, [tab!])).get(f.tab))).toBe(f.az);
  });

  it("uses the first counter for paid pickup only within the receiving profile", async () => {
    const f = await paidCounter();
    await inTx(v, (tx) =>
      createServiceZone(tx, {
        name: "A " + randomUUID(),
        departmentId: f.b,
        orderStart: "counter",
      }),
    );
    const counter = await inTx(v, (tx) =>
      createServiceZone(tx, {
        name: "Z " + randomUUID(),
        departmentId: f.b,
        orderStart: "counter",
      }),
    );
    const id = await pending(f);
    const bill = (await state(f.tab)).tab!;
    const accept = () =>
      post(f.desk.cookie, resolutionPath(id, "accept"), {
        revision: bill.revision,
        zoneId: f.bz,
        tableId: null,
      });
    expect.soft((await accept()).body).toMatchObject({
      error: { code: "department_transfer.table_required", params: { field: "tableId" } },
    });
    await inTx(v, (tx) =>
      setProfileServiceScope(tx, f.deskProfile, {
        departmentId: f.b,
        allowedZoneIds: [f.bz, counter.id],
        startingZoneId: f.bz,
      }),
    );
    expect((await accept()).body).toMatchObject({
      status: "accepted",
      destinationZoneId: counter.id,
    });
    expect(await inTx(v, async (tx) => (await orderWatchZones(tx, [bill])).get(f.tab))).toBe(
      counter.id,
    );
  });

  it("keeps transferred pickup available after closing a reopened bill", async () => {
    const f = await paidCounter();
    const deps = { ...v, admission: testTradingAdmission() };
    await inTx(v, (tx) => setZoneSalePolicyOverride(tx, f.bz, "orderStart", "counter"));
    const id = await pending(f);
    const revision = (await state(f.tab)).tab!.revision;
    const accept = await post(f.desk.cookie, resolutionPath(id, "accept"), {
      revision,
      zoneId: f.bz,
      tableId: null,
    });
    expect(accept.body).toMatchObject({ status: "accepted" });
    const listed = async () =>
      (await get(f.desk.cookie, "/api/orders/counter-waiting")).body.some(
        (row: { id: string }) => row.id === f.tab,
      );
    expect(await listed()).toBe(true);
    await inTx(v, (tx) => reopenBill(tx, deps, v.cfg, f.tab, revision, operator));
    await inTx(v, (tx) => closeReopenedBill(tx, deps, v.cfg, f.tab, "printed", operator));
    expect((await state(f.tab)).tab!.departmentId).toBe(f.a);
    expect(await listed()).toBe(true);
    const handover = await post(f.desk.cookie, `/api/orders/${f.tab}/collect`);
    expect(handover.status, JSON.stringify(handover.body)).toBe(200);
  });

  it("hides transfer and refuses a request while a paid order has a pending payment", async () => {
    const f = await paidCounter();
    await seedPendingCardPayment(suite.db, f.tab);
    expect(
      (await post(f.source.cookie, requestPath(f.tab), { destinationDepartmentId: f.b })).body,
    ).toMatchObject({ error: { code: "order.payment_in_flight" } });
    expect((await get(f.source.cookie, `/api/working-orders/${f.tab}/lines`)).body).toMatchObject({
      transferableFood: false,
    });
  });

  it("moves paid pickup and onward transfer rights without moving the sale", async () => {
    const f = await paidCounter();
    await inTx(v, async (tx) => {
      await setZoneSalePolicyOverride(tx, f.bz, "orderStart", "counter");
      await setDepartmentTransferSettings(tx, f.a, {
        receivingProfileId: f.sourceProfile,
        destinationDepartmentIds: [f.b],
      });
      await setDepartmentTransferSettings(tx, f.b, {
        receivingProfileId: f.deskProfile,
        destinationDepartmentIds: [f.a],
      });
    });
    const id = await pending(f);
    const before = await state(f.tab);
    const revision = before.tab!.revision;
    const accept = await post(f.desk.cookie, resolutionPath(id, "accept"), {
      revision,
      zoneId: f.bz,
      tableId: null,
    });
    expect(accept.body).toMatchObject({ status: "accepted" });
    expect(await state(f.tab)).toMatchObject({ tab: before.tab, context: before.context });
    const pickup = () =>
      inTx(v, async (tx) => (await orderWatchZones(tx, [before.tab!])).get(f.tab));
    expect(await pickup()).toBe(f.bz);
    await expectPaidServiceOnly(f, revision);
    expect((await get(f.source.cookie, requestPath(f.tab))).body.requests[0]).toMatchObject({
      currentDepartmentId: f.b,
    });
    expect(
      (await post(f.source.cookie, requestPath(f.tab), { destinationDepartmentId: f.b })).status,
    ).toBe(403);
    const back = await post(f.desk.cookie, requestPath(f.tab), { destinationDepartmentId: f.a });
    expect(back.body).toMatchObject({ sourceDepartmentId: f.b, status: "pending" });
    expect(
      (
        await post(f.source.cookie, resolutionPath(back.body.id, "accept"), {
          revision,
          zoneId: f.az,
          tableId: null,
        })
      ).status,
    ).toBe(200);
    expect(await pickup()).toBe(f.az);
    expect(await get(f.desk.cookie, `/api/working-orders/${f.tab}/lines`)).toMatchObject({
      status: 403,
      body: { error: { code: "service_zone.not_allowed" } },
    });
  });

  it("seats a parked Counter order and sends its burger once", async () => {
    const f = await ready();
    await inTx(v, (tx) => setZoneSalePolicyOverride(tx, f.az, "orderStart", "counter"));
    f.tab = await counterOrder(v, "Burger");
    await inTx(v, (tx) => retargetOrderServiceContext(tx, f.tab, f.az));
    const tableId = await v.table(randomUUID(), f.bz);
    const id = await pending(f);
    const before = await state(f.tab);
    expect(before.tab).toMatchObject({ allergyAnswer: null, partyId: null });
    expect(before.context.serviceMode).toBe("prepay");
    const preview = resolutionPath(id, "allergy-preview");
    expect((await post(f.other.cookie, preview, { tableId })).status).toBe(403);
    const outside = await v.table(randomUUID(), f.az);
    expect(await post(f.desk.cookie, preview, { tableId: outside })).toMatchObject({
      status: 403,
      body: { error: { code: "service_zone.not_allowed" } },
    });
    const read = await post(f.desk.cookie, preview, { tableId });
    expect(read.body).toMatchObject({ billId: f.tab, tableId, partyId: null, snapshot: null });
    expect(await state(f.tab)).toEqual(before);
    const result = await post(f.desk.cookie, resolutionPath(id, "accept"), {
      otherPartyId: read.body.partyId,
      allergy: { party: { answer: "none", guests: [] }, ticks: [] },
      revision: before.tab!.revision,
      zoneId: f.bz,
      tableId,
    });
    expect(result.body).toMatchObject({ status: "accepted" });
    const partyId = await inTx(v, (tx) => holderOf(tx, tableId));
    expect(partyId).not.toBeNull();
    expect((await state(f.tab)).tab!.partyId).toBe(partyId);
    expect(await inTx(v, (tx) => VENUE_SERVICE.readPartyAllergy(tx, partyId!))).toMatchObject({
      answer: "none",
    });
    expect(
      await inTx(v, (tx) =>
        ticketItemsWithBill(tx).where(eq(workingOrderLines.workingOrderId, f.tab)),
      ),
    ).toHaveLength(1);
  });

  it.each(["part-paid", "reopened"])(
    "accepts only a movable %s bill at an occupied table",
    async (kind) => {
      const f = await ready();
      f.tab = await counterOrder(v, "Burger");
      await inTx(v, (tx) => retargetOrderServiceContext(tx, f.tab, f.az));
      const deps = { ...v, admission: testTradingAdmission() };
      await inTx(v, async (tx) => {
        const priced = await priceForIssuance(tx, v.clock, v.backend, v.cfg, f.tab, {
          asked: true,
        });
        await issueUnpaidInvoice(
          tx,
          { db: suite.db, backend: v.backend, clock: v.clock, admission: deps.admission },
          v.cfg,
          priced,
          personId,
        );
      });
      await placeOrder(deps, v.cfg, f.tab, personId);
      if (kind === "reopened") {
        const revision = (await state(f.tab)).tab!.revision;
        await inTx(v, (tx) => reopenBill(tx, deps, v.cfg, f.tab, revision, operator));
      } else {
        await takeBillPayment(
          deps,
          v.cfg,
          f.tab,
          {
            submissionId: randomUUID(),
            kind: "contribution",
            amount: "1.00",
            method: "cash",
            tendered: "1.00",
            applied: "1.00",
            tip: "0.00",
          },
          operator,
        );
      }
      const tableId = await v.table(randomUUID(), f.bz);
      const seated = await seat(v, tableId);
      const id = await pending(f);
      const before = await state(f.tab);
      const payments = () =>
        suite.db.select().from(billPayments).where(eq(billPayments.workingOrderId, f.tab));
      const paid = await payments();
      const result = await post(f.desk.cookie, resolutionPath(id, "accept"), {
        revision: before.tab!.revision,
        zoneId: f.bz,
        tableId,
      });
      if (kind === "reopened") {
        expect(result.body).toMatchObject({
          error: { code: "department_transfer.structure_unsupported" },
        });
        expect(await state(f.tab)).toEqual(before);
        return;
      }
      expect(paid).toHaveLength(1);
      expect(result.body).toMatchObject({ status: "accepted" });
      expect((await state(f.tab)).tab).toMatchObject({
        partyId: seated.partyId,
        billNumber: 2,
        status: "placed",
        deliveryTableId: null,
      });
      expect(await payments()).toEqual(paid);
    },
  );

  it("preserves issued fiscal rows, recorded line contexts and outstanding kitchen work", async () => {
    const f = await ready();
    f.tab = await counterOrder(v, "Burger");
    await withTransaction(suite.db, (tx) => retargetOrderServiceContext(tx, f.tab, f.az));
    const cfg = requestCfg(v.cfg, f.source);
    const invoice = await withTransaction(suite.db, async (tx) => {
      const priced = await priceForIssuance(tx, v.clock, v.backend, cfg, f.tab, { asked: true });
      return issueUnpaidInvoice(
        tx,
        { db: suite.db, backend: v.backend, clock: v.clock, admission: testTradingAdmission() },
        cfg,
        priced,
        personId,
      );
    });
    await placeOrder(
      { admission: testTradingAdmission(), db: suite.db, backend: v.backend, clock: v.clock },
      cfg,
      f.tab,
      personId,
    );
    async function history() {
      return withTransaction(suite.db, async (tx) => {
        const lineRows = await tx
          .select()
          .from(workingOrderLines)
          .where(eq(workingOrderLines.workingOrderId, f.tab));
        const contexts = lineRows.filter((line) => line.menuItemId !== null);
        const kitchen = await ticketItemsWithBill(tx).where(
          eq(workingOrderLines.workingOrderId, f.tab),
        );
        const recordedSales = await tx.select().from(sales).where(eq(sales.workingOrderId, f.tab));
        const recordedLines = await tx
          .select()
          .from(saleLines)
          .where(eq(saleLines.saleId, invoice.saleId));
        const fiscal = await tx.select().from(verifactuRecords);
        return { lineRows, contexts, kitchen, recordedSales, recordedLines, fiscal };
      });
    }
    const before = await history();
    expect(before.lineRows).toHaveLength(1);
    expect(before.contexts).toHaveLength(1);
    expect(before.kitchen.length).toBeGreaterThan(0);
    expect(before.kitchen[0]).toMatchObject({ state: "queued" });
    expect(before.recordedSales).toHaveLength(1);
    expect(before.recordedLines).toHaveLength(1);
    expect(before.fiscal.length).toBeGreaterThan(0);
    const current = await state(f.tab);
    const id = await pending(f);
    expect(
      await post(f.desk.cookie, resolutionPath(id, "accept"), {
        revision: current.tab!.revision,
        zoneId: f.bz,
        tableId: null,
      }),
    ).toMatchObject({ status: 200, body: { status: "accepted" } });
    expect((await state(f.tab)).tab).toMatchObject({
      status: "placed",
      revision: current.tab!.revision + 1,
    });
    expect((await state(f.tab)).context.zoneId).toBe(f.bz);
    expect(await history()).toEqual(before);
  });
  it("rechecks the device action after the session check and before acceptance", async () => {
    const f = await ready();
    const id = await pending(f);
    const result = await whileReadingBody(
      f.desk.cookie,
      resolutionPath(id, "accept"),
      { revision: 0, zoneId: f.bz, tableId: null },
      () =>
        suite.db
          .update(deviceProfiles)
          .set({ capabilities: CAPABILITY_FLAGS.filter((x) => x !== "take-orders") })
          .where(eq(deviceProfiles.id, f.deskProfile)),
    );
    expect(result).toMatchObject({
      status: 403,
      body: { error: { code: "device.forbidden_action" } },
    });
    expect((await state(f.tab)).requests[0]!.status).toBe("pending");
  });
  it("rechecks device revocation before acceptance", async () => {
    const f = await ready();
    const id = await pending(f);
    const result = await whileReadingBody(
      f.desk.cookie,
      resolutionPath(id, "accept"),
      { revision: 0, zoneId: f.bz, tableId: null },
      () => suite.db.update(devices).set({ active: false }).where(eq(devices.id, f.desk.deviceId)),
    );
    expect(result).toMatchObject({ status: 401, body: { error: { code: "device.unauthorized" } } });
    expect((await state(f.tab)).requests[0]!.status).toBe("pending");
  });
  it("rechecks an ended session before acceptance", async () => {
    const f = await ready();
    const id = await pending(f);
    const result = await whileReadingBody(
      f.desk.cookie,
      resolutionPath(id, "accept"),
      { revision: 0, zoneId: f.bz, tableId: null },
      () =>
        suite.db
          .update(tillSessions)
          .set({ endedAt: new Date().toISOString() })
          .where(eq(tillSessions.deviceId, f.desk.deviceId)),
    );
    expect(result).toMatchObject({ status: 401, body: { error: { code: "session.not_open" } } });
    expect((await state(f.tab)).requests[0]!.status).toBe("pending");
  });
});

async function get(cookie: string, path: string) {
  const response = await app.request(path, { headers: { cookie } });
  const text = await response.text();
  return {
    status: response.status,
    body: text.startsWith("{") || text.startsWith("[") ? JSON.parse(text) : text,
  };
}

async function departmentlessTill() {
  const [profile] = await seedDeviceProfiles(suite.db, {
    name: randomUUID(),
    formFactor: "pos",
    capabilities: [...CAPABILITY_FLAGS],
  });
  return { profileId: profile!.id, ...(await login(profile!.id)) };
}

describe("departmentless transfer monitoring", () => {
  it.each([
    ["incoming", { receiving: false, count: 0, requests: [] }],
    ["sent", { canSend: false, requests: [] }],
    ["selected tab", { requests: [] }],
  ] as const)(
    "answers repeated %s polls quietly without exposing another department's requests",
    async (path, body) => {
      const f = await ready();
      await pending(f);
      const till = await departmentlessTill();
      logged.length = 0;
      for (let poll = 0; poll < 2; poll++) {
        const url =
          path === "selected tab" ? requestPath(f.tab) : `/api/department-transfers/${path}`;
        expect(await get(till.cookie, url)).toEqual({
          status: 200,
          body,
        });
      }
      expect(logged).toEqual([]);
    },
  );

  it("keeps detail, destinations and transfer writes refused", async () => {
    const f = await ready();
    const id = await pending(f);
    const till = await departmentlessTill();
    for (const path of [
      `/api/department-transfers/${id}`,
      "/api/department-transfers/destinations",
    ])
      expect(await get(till.cookie, path)).toMatchObject({
        status: 403,
        body: { error: { code: "department_transfer.not_allowed" } },
      });
    for (const [path, body] of [
      [requestPath(f.tab), { destinationDepartmentId: f.b }],
      [resolutionPath(id, "withdraw"), {}],
      [resolutionPath(id, "accept"), { revision: 0, zoneId: f.bz, tableId: null }],
      [resolutionPath(id, "decline"), { reason: "No" }],
    ] as const)
      expect(await post(till.cookie, path, body)).toMatchObject({
        status: 403,
        body: { error: { code: "department_transfer.not_allowed" } },
      });
    expect((await state(f.tab)).requests[0]!.status).toBe("pending");
    expect((await state(f.tab)).context.zoneId).toBe(f.az);
  });

  for (const change of ["action", "admission", "suspended", "revoked"] as const)
    it(`still refuses departmentless monitor reads after ${change}`, async () => {
      const till = await departmentlessTill();
      if (change === "action")
        await suite.db
          .update(deviceProfiles)
          .set({ capabilities: CAPABILITY_FLAGS.filter((flag) => flag !== "take-orders") })
          .where(eq(deviceProfiles.id, till.profileId));
      if (change === "admission")
        await withTransaction(suite.db, (tx) =>
          setProfileAdmission(tx, till.profileId, {
            admittedStaffRoleIds: [],
          }),
        );
      if (change === "suspended")
        await suite.db
          .update(persons)
          .set(withFoldedPersonChanges({ status: "suspended" }))
          .where(eq(persons.id, personId));
      if (change === "revoked")
        await suite.db.update(devices).set({ active: false }).where(eq(devices.id, till.deviceId));
      try {
        for (const path of ["incoming", "sent"])
          expect(await get(till.cookie, `/api/department-transfers/${path}`)).toMatchObject({
            status: change === "revoked" ? 401 : 403,
            body: {
              error: {
                code: {
                  action: "device.forbidden_action",
                  admission: "device_profile.not_admitted",
                  suspended: "person.suspended",
                  revoked: "device.unauthorized",
                }[change],
              },
            },
          });
      } finally {
        if (change === "suspended")
          await suite.db
            .update(persons)
            .set(withFoldedPersonChanges({ status: "active" }))
            .where(eq(persons.id, personId));
      }
    });

  it("reads a newly assigned receiving department", async () => {
    const f = await ready();
    const id = await pending(f);
    const till = await departmentlessTill();
    expect(await get(till.cookie, "/api/department-transfers/incoming")).toMatchObject({
      status: 200,
      body: { receiving: false, requests: [] },
    });
    logged.length = 0;
    await withTransaction(suite.db, async (tx) => {
      await setProfileServiceScope(tx, till.profileId, {
        departmentId: f.b,
        allowedZoneIds: [f.bz],
        startingZoneId: f.bz,
      });
      await setDepartmentTransferSettings(tx, f.b, {
        receivingProfileId: till.profileId,
        destinationDepartmentIds: [],
      });
    });
    expect(await get(till.cookie, "/api/department-transfers/incoming")).toMatchObject({
      status: 200,
      body: { receiving: true, count: 1, requests: [{ id }] },
    });
    expect(logged).toEqual([]);
  });
});

describe("department transfer durable reads", () => {
  it("shows only configured usable destinations without granting destination browsing", async () => {
    const f = await ready();
    const choices = await get(f.source.cookie, "/api/department-transfers/destinations");
    expect(choices.status).toBe(200);
    expect(choices.body.destinations).toEqual([{ id: f.b, name: expect.any(String) }]);
    expect(await get(f.desk.cookie, "/api/department-transfers/destinations")).toEqual({
      status: 200,
      body: { destinations: [] },
    });
    const id = await pending(f);
    expect(await get(f.source.cookie, `/api/department-transfers/${id}`)).toMatchObject({
      status: 403,
      body: { error: { code: "department_transfer.not_allowed" } },
    });
    expect(await get(f.desk.cookie, `/api/working-orders/${f.tab}/lines`)).toMatchObject({
      status: 403,
      body: { error: { code: "service_zone.not_allowed" } },
    });
  });
  it("rebuilds the same pending queue for two receiving devices and after a new login", async () => {
    const f = await ready();
    const id = await pending(f);
    for (const desk of [f.desk, await login(f.deskProfile), await login(f.deskProfile)]) {
      const result = await get(desk.cookie, "/api/department-transfers/incoming");
      expect(result).toMatchObject({
        status: 200,
        body: {
          receiving: true,
          count: 1,
          requests: [{ id, tabId: f.tab, status: "pending" }],
        },
      });
      expect(result.body.requests).toHaveLength(1);
    }
    expect((await state(f.tab)).requests[0]!.status).toBe("pending");
  });
  for (const who of ["source", "other"] as const)
    it(`tells the ${who} profile it receives nothing, without a logged refusal, and refuses it a request's detail`, async () => {
      const f = await ready();
      const id = await pending(f);
      logged.length = 0;
      expect(await get(f[who].cookie, "/api/department-transfers/incoming")).toEqual({
        status: 200,
        body: { receiving: false, count: 0, requests: [] },
      });
      expect(logged).not.toContain("department_transfer.not_allowed");
      expect(await get(f[who].cookie, `/api/department-transfers/${id}`)).toMatchObject({
        status: 403,
        body: { error: { code: "department_transfer.not_allowed" } },
      });
    });
  it("reads the latest placed tab and outstanding kitchen instructions without resolving it", async () => {
    const f = await ready();
    f.tab = await counterOrder(v, "Burger");
    await withTransaction(suite.db, (tx) => retargetOrderServiceContext(tx, f.tab, f.az));
    await suite.db
      .update(workingOrderLines)
      .set({ unitName: { en: "kg" }, soldInEach: false, countAsPortions: false })
      .where(eq(workingOrderLines.workingOrderId, f.tab));
    await placeOrder(
      { admission: testTradingAdmission(), db: suite.db, backend: v.backend, clock: v.clock },
      requestCfg(v.cfg, f.source),
      f.tab,
      personId,
    );
    const id = await pending(f);
    const [line] = await suite.db
      .select()
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, f.tab));
    const [ticket] = await ticketItemsWithBill(suite.db).where(
      eq(workingOrderLines.workingOrderId, f.tab),
    );
    await suite.db.update(workingOrders).set({ revision: 7 }).where(eq(workingOrders.id, f.tab));
    await suite.db
      .update(ticketItems)
      .set({ note: "Keep pickup at the deli", state: "preparing" })
      .where(eq(ticketItems.id, ticket!.id));
    const before = await state(f.tab);
    for (let i = 0; i < 2; i++) {
      const detail = await get(f.desk.cookie, `/api/department-transfers/${id}`);
      expect(detail).toMatchObject({
        status: 200,
        body: {
          request: { id, status: "pending" },
          tab: { id: f.tab, revision: 7, status: "placed" },
          lines: [
            {
              id: line!.id,
              name: "Burger",
              unitName: { en: "kg" },
              quantity: "1.000",
              unitPriceGross: "12.00",
            },
          ],
          outstandingWork: [
            {
              id: ticket!.id,
              lineId: line!.id,
              stationId: ticket!.stationId,
              state: "preparing",
              note: "Keep pickup at the deli",
              firedAt: ticket!.firedAt,
            },
          ],
        },
      });
    }
    expect(await state(f.tab)).toEqual(before);
    expect(await get(f.desk.cookie, `/api/working-orders/${f.tab}/lines`)).toMatchObject({
      status: 403,
    });
  });
  for (const action of ["accept", "decline", "withdraw"] as const)
    it(`updates every receiver and the sender after ${action}`, async () => {
      const f = await ready();
      const id = await pending(f);
      const second = await login(f.deskProfile);
      expect(await get(f.source.cookie, requestPath(f.tab))).toMatchObject({
        status: 200,
        body: { requests: [{ id, status: "pending" }] },
      });
      await post(
        action === "withdraw" ? f.source.cookie : f.desk.cookie,
        resolutionPath(id, action),
        action === "accept" ? { revision: 0, zoneId: f.bz } : { reason: "Closing" },
      );
      const status = { accept: "accepted", decline: "declined", withdraw: "withdrawn" }[action];
      expect(await get(f.source.cookie, requestPath(f.tab))).toMatchObject({
        status: 200,
        body: {
          requests: [
            { id, status, resolvedBy: personId, reason: action === "decline" ? "Closing" : null },
          ],
        },
      });
      expect(await get(f.other.cookie, "/api/department-transfers/incoming")).toEqual({
        status: 200,
        body: { receiving: false, count: 0, requests: [] },
      });
      for (const desk of [f.desk, second]) {
        expect(await get(desk.cookie, "/api/department-transfers/incoming")).toEqual({
          status: 200,
          body: {
            receiving: true,
            count: 0,
            requests: [],
            receivedHistory: [expect.objectContaining({ id, status })],
          },
        });
        expect(await get(desk.cookie, `/api/department-transfers/${id}`)).toMatchObject({
          status: 409,
          body: {
            error: {
              code: "department_transfer.not_pending",
              params: { requestId: id, outcome: status },
            },
          },
        });
      }
    });
  it("does not expose another source department's status", async () => {
    const f = await ready();
    await pending(f);
    expect(await get(f.other.cookie, requestPath(f.tab))).toMatchObject({
      status: 403,
      body: { error: { code: "department_transfer.not_allowed" } },
    });
  });
  it("refuses source reads outside its zone before acceptance", async () => {
    const f = await ready();
    await pending(f);
    await withTransaction(suite.db, (tx) => retargetOrderServiceContext(tx, f.tab, f.hidden));
    expect(await get(f.source.cookie, requestPath(f.tab))).toMatchObject({
      status: 403,
      body: { error: { code: "service_zone.not_allowed" } },
    });
  });
  it("hides a destination once its receiving profile is retired", async () => {
    const f = await ready();
    await suite.db
      .update(deviceProfiles)
      .set({ retiredAt: new Date().toISOString() })
      .where(eq(deviceProfiles.id, f.deskProfile));
    expect(await get(f.source.cookie, "/api/department-transfers/destinations")).toEqual({
      status: 200,
      body: { destinations: [] },
    });
  });
  it("rechecks receiving admission on reads", async () => {
    const f = await ready();
    const id = await pending(f);
    await withTransaction(suite.db, (tx) =>
      setProfileAdmission(tx, f.deskProfile, { admittedStaffRoleIds: [] }),
    );
    for (const path of ["/api/department-transfers/incoming", `/api/department-transfers/${id}`])
      expect(await get(f.desk.cookie, path)).toMatchObject({
        status: 403,
        body: { error: { code: "device_profile.not_admitted" } },
      });
  });
});

describe("department transfer read boundaries", () => {
  it("returns empty source history for an eligible tab before its first request", async () => {
    const f = await ready();
    expect(await get(f.source.cookie, requestPath(f.tab))).toEqual({
      status: 200,
      body: { requests: [] },
    });
    expect(await get(f.other.cookie, requestPath(f.tab))).toMatchObject({
      status: 403,
      body: { error: { code: "department_transfer.not_allowed" } },
    });
  });
  it("does not include another department's incoming request", async () => {
    const f = await ready();
    const unrelated = await ready();
    const id = await pending(f);
    await pending(unrelated);
    const queue = await get(f.desk.cookie, "/api/department-transfers/incoming");
    expect(queue).toMatchObject({ status: 200, body: { count: 1, requests: [{ id }] } });
    expect(queue.body.requests).toHaveLength(1);
  });
  it("uses the currently designated desk rather than the desk at request time", async () => {
    const f = await ready();
    const id = await pending(f);
    await withTransaction(suite.db, (tx) =>
      setDepartmentTransferSettings(tx, f.b, {
        receivingProfileId: f.otherProfile,
        destinationDepartmentIds: [],
      }),
    );
    expect(await get(f.desk.cookie, "/api/department-transfers/incoming")).toEqual({
      status: 200,
      body: { receiving: false, count: 0, requests: [] },
    });
    expect(await get(f.desk.cookie, `/api/department-transfers/${id}`)).toMatchObject({
      status: 403,
      body: { error: { code: "department_transfer.not_allowed" } },
    });
    expect(await get(f.other.cookie, "/api/department-transfers/incoming")).toMatchObject({
      status: 200,
      body: { receiving: true, count: 1, requests: [{ id }] },
    });
  });
  it("keeps ready work outstanding and excludes made-here work", async () => {
    const f = await ready();
    f.tab = await counterOrder(v, "Burger");
    await withTransaction(suite.db, (tx) => retargetOrderServiceContext(tx, f.tab, f.az));
    await placeOrder(
      { admission: testTradingAdmission(), db: suite.db, backend: v.backend, clock: v.clock },
      requestCfg(v.cfg, f.source),
      f.tab,
      personId,
    );
    const id = await pending(f);
    const [ticket] = await ticketItemsWithBill(suite.db).where(
      eq(workingOrderLines.workingOrderId, f.tab),
    );
    expect(
      (await get(f.desk.cookie, `/api/department-transfers/${id}`)).body.outstandingWork,
    ).toEqual([expect.objectContaining({ id: ticket!.id })]);
    await suite.db
      .update(ticketItems)
      .set({ state: "ready", readyAt: new Date().toISOString() })
      .where(eq(ticketItems.id, ticket!.id));
    const before = await suite.db.select().from(ticketItems).where(eq(ticketItems.id, ticket!.id));
    const detail = await get(f.desk.cookie, `/api/department-transfers/${id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.outstandingWork).toEqual([
      expect.objectContaining({ id: ticket!.id, state: "ready" }),
    ]);
    expect(detail.body.outstandingWork[0]).not.toHaveProperty("awayAt");
    expect(await suite.db.select().from(ticketItems).where(eq(ticketItems.id, ticket!.id))).toEqual(
      before,
    );
    await suite.db
      .update(ticketItems)
      .set({ madeHere: true })
      .where(eq(ticketItems.id, ticket!.id));
    expect(
      (await get(f.desk.cookie, `/api/department-transfers/${id}`)).body.outstandingWork,
    ).toEqual([]);
  });
  it("carries a dish waiting for the pass with its request time and no fire time", async () => {
    const f = await ready();
    f.tab = await counterOrder(v, "Burger");
    await withTransaction(suite.db, (tx) => retargetOrderServiceContext(tx, f.tab, f.az));
    await placeOrder(
      { admission: testTradingAdmission(), db: suite.db, backend: v.backend, clock: v.clock },
      requestCfg(v.cfg, f.source),
      f.tab,
      personId,
    );
    const id = await pending(f);
    const [ticket] = await ticketItemsWithBill(suite.db).where(
      eq(workingOrderLines.workingOrderId, f.tab),
    );
    const requestedAt = "2026-11-03T10:00:00.000Z";
    await suite.db
      .update(ticketItems)
      .set({ requestedAt, firedAt: null })
      .where(eq(ticketItems.id, ticket!.id));
    const detail = await get(f.desk.cookie, `/api/department-transfers/${id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.outstandingWork).toEqual([
      expect.objectContaining({ id: ticket!.id, requestedAt, firedAt: null }),
    ]);
  });
  it("lists the dishes of one send in the bill's line order whatever their ticket ids", async () => {
    const f = await ready();
    f.tab = await counterOrder(v, "Burger", "Paella", "Flan", TORTE, "Burger", "Paella");
    await withTransaction(suite.db, (tx) => retargetOrderServiceContext(tx, f.tab, f.az));
    await placeOrder(
      { admission: testTradingAdmission(), db: suite.db, backend: v.backend, clock: v.clock },
      requestCfg(v.cfg, f.source),
      f.tab,
      personId,
    );
    const id = await pending(f);
    const tickets = await suite.db
      .select({
        id: ticketItems.id,
        queuedAt: ticketItems.queuedAt,
        lineNo: workingOrderLines.lineNo,
      })
      .from(ticketItems)
      .innerJoin(workingOrderLines, eq(workingOrderLines.id, ticketItems.workingOrderLineId))
      .where(eq(workingOrderLines.workingOrderId, f.tab));
    expect(tickets).toHaveLength(6);
    expect(new Set(tickets.map((ticket) => ticket.queuedAt)).size).toBe(1);
    // Ticket ids descending against line order, so a sort that falls back to the id reverses the bill.
    const descendingIds = tickets.map(() => randomUUID()).sort((x, y) => (x < y ? 1 : -1));
    const inLineOrder = [...tickets].sort((x, y) => x.lineNo - y.lineNo);
    for (const [index, ticket] of inLineOrder.entries())
      await suite.db
        .update(ticketItems)
        .set({ id: descendingIds[index]! })
        .where(eq(ticketItems.id, ticket.id));
    const detail = await get(f.desk.cookie, `/api/department-transfers/${id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.outstandingWork.map((work: { id: string }) => work.id)).toEqual(
      descendingIds,
    );
    expect(detail.body.outstandingWork.map((work: { lineId: string }) => work.lineId)).toEqual(
      detail.body.lines.map((line: { id: string }) => line.id),
    );
  });
  it.each([
    { name: "held", active: 2000, served: 0, held: true, included: true },
    { name: "partly served", active: 2000, served: 1000, held: false, included: true },
    { name: "fully served", active: 2000, served: 2000, held: false, included: false },
    { name: "cancelled remainder", active: 1000, served: 1000, held: false, included: false },
    { name: "all cancelled", active: 0, served: 0, held: false, included: false },
    { name: "legacy quantity", active: null, served: 1000, held: false, included: true },
    {
      name: "legacy quantity fully served",
      active: null,
      served: 2000,
      held: false,
      included: false,
    },
  ])(
    "A773 no dispatch state: transfer preview handles $name work",
    async ({ active, served, held, included }) => {
      const f = await ready();
      f.tab = await counterOrder(v, "Burger");
      await withTransaction(suite.db, (tx) => retargetOrderServiceContext(tx, f.tab, f.az));
      await suite.db
        .update(workingOrderLines)
        .set({ quantity: 2000 })
        .where(eq(workingOrderLines.workingOrderId, f.tab));
      await placeOrder(
        { admission: testTradingAdmission(), db: suite.db, backend: v.backend, clock: v.clock },
        requestCfg(v.cfg, f.source),
        f.tab,
        personId,
      );
      const id = await pending(f);
      const [ticket] = await ticketItemsWithBill(suite.db).where(
        eq(workingOrderLines.workingOrderId, f.tab),
      );
      await suite.db
        .update(workingOrderLines)
        .set({ servedQuantity: served })
        .where(eq(workingOrderLines.id, ticket!.workingOrderLineId));
      await suite.db
        .update(ticketItems)
        .set({ quantity: active, firedAt: held ? null : ticket!.firedAt })
        .where(eq(ticketItems.id, ticket!.id));
      const before = {
        lines: await suite.db
          .select()
          .from(workingOrderLines)
          .where(eq(workingOrderLines.workingOrderId, f.tab)),
        tickets: await ticketItemsWithBill(suite.db).where(
          eq(workingOrderLines.workingOrderId, f.tab),
        ),
        transfer: await state(f.tab),
      };
      const detail = await get(f.desk.cookie, `/api/department-transfers/${id}`);
      expect(detail.status).toBe(200);
      expect(detail.body.outstandingWork.map((work: { id: string }) => work.id)).toEqual(
        included ? [ticket!.id] : [],
      );
      expect({
        lines: await suite.db
          .select()
          .from(workingOrderLines)
          .where(eq(workingOrderLines.workingOrderId, f.tab)),
        tickets: await ticketItemsWithBill(suite.db).where(
          eq(workingOrderLines.workingOrderId, f.tab),
        ),
        transfer: await state(f.tab),
      }).toEqual(before);
    },
  );
  for (const kind of ["revoked", "suspended", "action"] as const)
    it(`refuses reads after the receiver is ${kind}`, async () => {
      const f = await ready();
      const id = await pending(f);
      if (kind === "revoked")
        await suite.db
          .update(devices)
          .set({ active: false })
          .where(eq(devices.id, f.desk.deviceId));
      if (kind === "suspended")
        await suite.db
          .update(persons)
          .set(withFoldedPersonChanges({ status: "suspended" }))
          .where(eq(persons.id, personId));
      if (kind === "action")
        await suite.db
          .update(deviceProfiles)
          .set({ capabilities: CAPABILITY_FLAGS.filter((x) => x !== "take-orders") })
          .where(eq(deviceProfiles.id, f.deskProfile));
      try {
        for (const path of [
          "/api/department-transfers/incoming",
          `/api/department-transfers/${id}`,
        ])
          expect(await get(f.desk.cookie, path)).toMatchObject({
            status: kind === "revoked" ? 401 : 403,
            body: {
              error: {
                code:
                  kind === "revoked"
                    ? "device.unauthorized"
                    : kind === "suspended"
                      ? "person.suspended"
                      : "device.forbidden_action",
              },
            },
          });
      } finally {
        if (kind === "suspended")
          await suite.db
            .update(persons)
            .set(withFoldedPersonChanges({ status: "active" }))
            .where(eq(persons.id, personId));
      }
    });
  it("refuses unknown and malformed request ids", async () => {
    const f = await ready();
    expect(await get(f.desk.cookie, `/api/department-transfers/${randomUUID()}`)).toMatchObject({
      status: 404,
      body: { error: { code: "department_transfer.not_found" } },
    });
    expect(await get(f.desk.cookie, "/api/department-transfers/bad-id")).toMatchObject({
      status: 400,
      body: { error: { code: "management.request_invalid", params: { field: "requestId" } } },
    });
  });
});

describe("department-wide sent transfer discovery", () => {
  it("discovers every sent tab after acceptance and a fresh source login without destination browsing", async () => {
    const f = await ready();
    const first = await pending(f);
    const secondTab = await seedWorkingOrder(suite.db, {
      source: "operator_script",
    });
    await withTransaction(suite.db, (tx) => recordOrderServiceContext(tx, secondTab!.id, f.az));
    const second = await pending({ ...f, tab: secondTab!.id });
    const unrelated = await ready();
    await pending(unrelated);
    expect(
      await post(f.desk.cookie, resolutionPath(first, "accept"), { revision: 0, zoneId: f.bz }),
    ).toMatchObject({ status: 200 });
    for (const source of [f.source, await login(f.sourceProfile)]) {
      const result = await get(source.cookie, "/api/department-transfers/sent");
      expect(result.status).toBe(200);
      expect(result.body.requests).toHaveLength(2);
      expect(result.body.requests).toEqual([
        expect.objectContaining({ id: first, tabId: f.tab, status: "accepted" }),
        expect.objectContaining({ id: second, tabId: secondTab!.id, status: "pending" }),
      ]);
      expect(await get(source.cookie, `/api/working-orders/${f.tab}/lines`)).toMatchObject({
        status: 403,
      });
    }
    expect(await get(f.desk.cookie, "/api/department-transfers/sent")).toEqual({
      status: 200,
      body: { canSend: true, requests: [] },
    });
  });
  it("requires an active admitted operator and the profile's ordering action for discovery", async () => {
    const f = await ready();
    await pending(f);
    expect(await get("", "/api/department-transfers/sent")).toMatchObject({
      status: 401,
      body: { error: { code: "session.required" } },
    });
    await suite.db
      .update(deviceProfiles)
      .set({ capabilities: CAPABILITY_FLAGS.filter((flag) => flag !== "take-orders") })
      .where(eq(deviceProfiles.id, f.sourceProfile));
    expect(await get(f.source.cookie, "/api/department-transfers/sent")).toMatchObject({
      status: 403,
      body: { error: { code: "device.forbidden_action" } },
    });
  });
});

describe("department transfer tab lifecycle", () => {
  async function withdrawn(f: Awaited<ReturnType<typeof ready>>, id: string) {
    expect((await state(f.tab)).requests.find((row) => row.id === id)).toMatchObject({
      status: "withdrawn",
      revision: 1,
      resolvedAt: expect.any(String),
    });
    const queue = await app.request("/api/department-transfers/incoming", {
      headers: { cookie: f.desk.cookie },
    });
    expect(queue.status).toBe(200);
    expect((await queue.json()).requests.map((row: { id: string }) => row.id)).not.toContain(id);
    const stale = await post(f.desk.cookie, resolutionPath(id, "accept"), {
      revision: 0,
      zoneId: f.bz,
      tableId: null,
    });
    expect(stale.body).toMatchObject({ error: { code: "department_transfer.not_pending" } });
  }
  it("abandons a held tab and withdraws its pending request", async () => {
    const f = await ready();
    const id = await pending(f);
    await abandonHeldOrder({ db: suite.db }, v.cfg, f.tab);
    expect((await state(f.tab)).tab!.status).toBe("abandoned");
    await withdrawn(f, id);
  });
  async function pendingPartyFixture(f: Awaited<ReturnType<typeof ready>>) {
    const [row] = await withTransaction(suite.db, (tx) =>
      tx
        .insert(departmentTransferRequests)
        .values({
          tabId: f.tab,
          sourceDepartmentId: f.a,
          destinationDepartmentId: f.b,
          senderId: personId,
        })
        .returning(),
    );
    return row!.id;
  }
  it("closes an empty party and withdraws each abandoned tab request", async () => {
    const f = await ready();
    const table = await v.table(randomUUID(), f.az);
    const party = await withTransaction(suite.db, async (tx) => {
      const party = await openParty(tx, { tableId: table, guestCount: null, operatorId: personId });
      await takeIntoParty(tx, v.cfg, f.tab, party.partyId, f.az);
      await numberBill(tx, f.tab, party.partyId);
      return party.partyId;
    });
    const id = await pendingPartyFixture(f);
    await withTransaction(suite.db, (tx) => closeParty(tx, party, [f.tab], personId));
    expect((await state(f.tab)).tab!.status).toBe("abandoned");
    await withdrawn(f, id);
  });
  it.each([false, true])(
    "closing a party withdraws a placed bill request while keeping its unpaid invoice (absorbed: %s)",
    async (absorbed) => {
      const f = await ready();
      f.tab = await counterOrder(v, "Water");
      const table = await v.table(randomUUID(), f.az);
      const rootTable = absorbed ? await v.table(randomUUID(), f.az) : table;
      const party = await withTransaction(suite.db, async (tx) => {
        const party = await openParty(tx, {
          tableId: table,
          guestCount: null,
          operatorId: personId,
        });
        await writePartyAllergy(tx, party.partyId, { answer: "none", guests: [] }, personId);
        await takeIntoParty(tx, v.cfg, f.tab, party.partyId, f.az);
        await numberBill(tx, f.tab, party.partyId);
        const priced = await priceForIssuance(tx, v.clock, v.backend, v.cfg, f.tab, {
          asked: true,
        });
        await issueUnpaidInvoice(
          tx,
          { db: suite.db, backend: v.backend, clock: v.clock, admission: testTradingAdmission() },
          v.cfg,
          priced,
          personId,
        );
        await tx.update(workingOrders).set({ status: "placed" }).where(eq(workingOrders.id, f.tab));
        if (absorbed) {
          const root = await openParty(tx, {
            tableId: rootTable,
            guestCount: null,
            operatorId: personId,
          });
          await tx
            .update(parties)
            .set({
              state: "closed",
              closedAt: new Date().toISOString(),
              closedBy: personId,
              mergedIntoPartyId: root.partyId,
            })
            .where(eq(parties.id, party.partyId));
          // As combineParties does when it closes a party into another.
          await VENUE_SERVICE.rescopeBillNumbers(tx, [f.tab], root.partyId);
          return root.partyId;
        }
        return party.partyId;
      });
      const id = await pendingPartyFixture(f);
      const before = await suite.db.select().from(sales).where(eq(sales.workingOrderId, f.tab));
      await setBuiltInRoleForTest(suite.db, personId, "supervisor");
      try {
        const departure = await post(f.source.cookie, `/api/parties/${party}/unpaid-departure`, {
          billId: f.tab,
          expectedPartyRevision: 0,
          reason: "Guests left without paying",
        });
        expect(departure).toMatchObject({
          status: 200,
          body: { state: "closed", departures: [{ workingOrderId: f.tab, amount: "2.00" }] },
        });
      } finally {
        await setBuiltInRoleForTest(suite.db, personId, "staff");
      }
      expect((await state(f.tab)).tab!.status).toBe("placed");
      await withdrawn(f, id);
      expect(await suite.db.select().from(sales).where(eq(sales.workingOrderId, f.tab))).toEqual(
        before,
      );
      const again = await post(f.source.cookie, requestPath(f.tab), {
        destinationDepartmentId: f.b,
      });
      expect(again.body).toMatchObject({ error: { code: "department_transfer.tab_unavailable" } });
    },
  );

  it("merges a tab and withdraws the request for the abandoned source", async () => {
    const f = await ready();
    const table = await v.table(randomUUID(), f.az);
    const target = await ready();
    await withTransaction(suite.db, async (tx) => {
      const party = await openParty(tx, { tableId: table, guestCount: null, operatorId: personId });
      await takeIntoParty(tx, v.cfg, f.tab, party.partyId, f.az);
      await numberBill(tx, f.tab, party.partyId);
      await takeIntoParty(tx, v.cfg, target.tab, party.partyId, f.az);
      await numberBill(tx, target.tab, party.partyId);
    });
    const id = await pendingPartyFixture(f);
    await withTransaction(suite.db, (tx) =>
      mergeCheckedBills(tx, v.cfg, target.tab, f.tab, {
        operatorId: personId,
        invoiceChoice: undefined,
      }),
    );
    expect((await state(f.tab)).tab!.status).toBe("abandoned");
    await withdrawn(f, id);
  });
  it("reassigns a tab into a party in the same zone and withdraws its pending request", async () => {
    const f = await ready();
    const id = await pending(f);
    const table = await v.table(randomUUID(), f.az);
    await withTransaction(suite.db, async (tx) => {
      const party = await openParty(tx, { tableId: table, guestCount: null, operatorId: personId });
      await takeIntoParty(tx, v.cfg, f.tab, party.partyId, f.az);
      await numberBill(tx, f.tab, party.partyId);
    });
    await withdrawn(f, id);
  });
  it("cancels a placed uninvoiced tab and withdraws its pending request", async () => {
    const f = await ready();
    f.tab = await counterOrder(v, "Water");
    await withTransaction(suite.db, (tx) => retargetOrderServiceContext(tx, f.tab, f.az));
    await placeOrder(
      { admission: testTradingAdmission(), db: suite.db, backend: v.backend, clock: v.clock },
      requestCfg(v.cfg, f.source),
      f.tab,
      personId,
    );
    const id = await pending(f);
    const [approver] = await seedPersons(suite.db, {
      displayName: "Transfer approver",
      pinHash: hashPin("6666"),
      role: "supervisor",
    });
    const cancellation = await cancelBillOnTill(
      { app, cookie: f.source.cookie, db: suite.db },
      f.tab,
      {
        override: { personId: approver!.id, pin: "6666" },
      },
    );
    expect(cancellation.status).toBe(200);
    expect((await state(f.tab)).tab!.status).toBe("abandoned");
    await withdrawn(f, id);
    expect(await suite.db.select().from(sales).where(eq(sales.workingOrderId, f.tab))).toEqual([]);
  });

  it("rolls back the withdrawal with a refused reassignment", async () => {
    const f = await ready();
    const id = await pending(f);
    const before = await state(f.tab);
    const table = await v.table(randomUUID(), f.az);
    await expect(
      withTransaction(suite.db, async (tx) => {
        const party = await openParty(tx, {
          tableId: table,
          guestCount: null,
          operatorId: personId,
        });
        await takeIntoParty(tx, v.cfg, f.tab, party.partyId, randomUUID());
      }),
    ).rejects.toMatchObject({ code: "service_zone.not_found" });
    expect(await state(f.tab)).toEqual(before);
    const accepted = await post(f.desk.cookie, resolutionPath(id, "accept"), {
      revision: before.tab!.revision,
      zoneId: f.bz,
      tableId: null,
    });
    expect(accepted).toMatchObject({ status: 200, body: { status: "accepted" } });
    const second = await post(f.source.cookie, requestPath(f.tab), {
      destinationDepartmentId: f.b,
    });
    expect(second.body).toMatchObject({ error: { code: "service_zone.not_allowed" } });
  });

  it("settles an issued bill owing nothing and withdraws its pending request", async () => {
    const f = await ready();
    const offer = await pricedInZone(v, f.az, "Water", "0.00");
    f.tab = randomUUID();
    await parkOrder({ db: suite.db }, v.cfg, {
      id: f.tab,
      zoneId: f.az,
      lines: [{ menuItemId: offer, quantity: "1" }],
      operatorId: personId,
    });
    const invoice = await withTransaction(suite.db, async (tx) => {
      const priced = await priceForIssuance(tx, v.clock, v.backend, v.cfg, f.tab, { asked: true });
      return issueUnpaidInvoice(
        tx,
        { db: suite.db, backend: v.backend, clock: v.clock, admission: testTradingAdmission() },
        v.cfg,
        priced,
        personId,
      );
    });
    const before = await suite.db.select().from(sales).where(eq(sales.workingOrderId, f.tab));
    expect(before).toMatchObject([{ total: 0 }]);
    const id = await pending(f);
    await withTransaction(suite.db, (tx) =>
      settleIssuedOwingNothing(tx, { clock: v.clock }, f.tab, invoice.saleId),
    );
    expect((await state(f.tab)).tab!.status).toBe("settled");
    await withdrawn(f, id);
    expect(await suite.db.select().from(sales).where(eq(sales.workingOrderId, f.tab))).toEqual(
      before,
    );
  });

  it.each(["integrated", "capture recovery", "issued integrated", "issued recovery"] as const)(
    "%s withdraws its request while preserving invoice history on retry",
    async (kind) => {
      const f = await ready();
      f.tab = await counterOrder(v, "Water");
      await withTransaction(suite.db, (tx) => retargetOrderServiceContext(tx, f.tab, f.az));
      const provider = new FakePaymentProvider(suite.db);
      const deps = { ...v, admission: testTradingAdmission() };
      if (kind.startsWith("issued")) {
        await withTransaction(suite.db, async (tx) => {
          const priced = await priceForIssuance(tx, v.clock, v.backend, v.cfg, f.tab, {
            asked: true,
          });
          await issueUnpaidInvoice(
            tx,
            { db: suite.db, backend: v.backend, clock: v.clock, admission: testTradingAdmission() },
            v.cfg,
            priced,
            personId,
          );
        });
        await placeOrder({ ...deps, admission: testTradingAdmission() }, v.cfg, f.tab, personId);
      }
      const id = await pending(f);
      const before = await suite.db.select().from(sales).where(eq(sales.workingOrderId, f.tab));
      const request = {
        submissionId: id,
        kind: "contribution",
        amount: "2.00",
        method: "card",
        entry: "reader",
        applied: "2.00",
        tip: "0.00",
      } as const;
      const pay = () =>
        takeReaderBillPayment({ ...deps, provider }, v.cfg, f.tab, request, operator);
      if (kind.endsWith("recovery")) {
        provider.crashNextCollect("captured");
        await expect(pay()).rejects.toThrow("after writing a captured row");
        expect((await settlePendingBillPayments(deps)).received).toBe(1);
      }
      expect((await pay()).outcome).toBe("received");
      expect((await state(f.tab)).tab!.status).toBe("settled");
      await withdrawn(f, id);
      const issued = await suite.db.select().from(sales).where(eq(sales.workingOrderId, f.tab));
      expect(issued).toHaveLength(1);
      if (kind.startsWith("issued")) expect(issued).toEqual(before);
      expect((await pay()).outcome).toBe("received");
      expect(provider.collectCalls).toHaveLength(1);
      expect(await suite.db.select().from(sales).where(eq(sales.workingOrderId, f.tab))).toEqual(
        issued,
      );
    },
  );

  it.each(["bill", "issued"] as const)(
    "%s settlement withdraws the pending request without creating another invoice on retry",
    async (kind) => {
      const f = await ready();
      f.tab = await counterOrder(v, "Water");
      await withTransaction(suite.db, (tx) => retargetOrderServiceContext(tx, f.tab, f.az));
      const deps = { db: suite.db, backend: v.backend, clock: v.clock };
      if (kind === "issued")
        await withTransaction(suite.db, async (tx) => {
          const priced = await priceForIssuance(tx, v.clock, v.backend, v.cfg, f.tab, {
            asked: true,
          });
          await issueUnpaidInvoice(
            tx,
            { db: suite.db, backend: v.backend, clock: v.clock, admission: testTradingAdmission() },
            v.cfg,
            priced,
            personId,
          );
        });
      if (kind === "issued")
        await placeOrder({ ...deps, admission: testTradingAdmission() }, v.cfg, f.tab, personId);
      const id = await pending(f);
      const pay = () =>
        takeBillPayment(
          { ...deps, admission: testTradingAdmission() },
          v.cfg,
          f.tab,
          {
            submissionId: id,
            kind: "contribution",
            amount: "2.00",
            method: "cash",
            tendered: "2.00",
            applied: "2.00",
            tip: "0.00",
          },
          operator,
        );
      const before = await suite.db.select().from(sales).where(eq(sales.workingOrderId, f.tab));
      await pay();
      expect((await state(f.tab)).tab!.status).toBe("settled");
      await withdrawn(f, id);
      const issued = await suite.db.select().from(sales).where(eq(sales.workingOrderId, f.tab));
      expect(issued).toHaveLength(1);
      if (kind === "issued") expect(issued).toEqual(before);
      await pay();
      expect(await suite.db.select().from(sales).where(eq(sales.workingOrderId, f.tab))).toEqual(
        issued,
      );
    },
  );
});

describe("human transfer identities", () => {
  it("names the tab and both departments in the receiving queue and source history after acceptance", async () => {
    const f = await ready();
    await withTransaction(suite.db, async (tx) => {
      await tx.update(departments).set({ name: "Deli counter" }).where(eq(departments.id, f.a));
      await tx.update(departments).set({ name: "Restaurant desk" }).where(eq(departments.id, f.b));
      await tx
        .update(workingOrders)
        .set({ label: "Former table", billName: "Ann's lunch", orderNumber: 80123 })
        .where(eq(workingOrders.id, f.tab));
    });
    const id = await pending(f);
    const summary = {
      orderNumber: 80123,
      tabLabel: "Ann's lunch",
      counter: true,
      sourceDepartmentName: "Deli counter",
      destinationDepartmentName: "Restaurant desk",
    };
    const incoming = await get(f.desk.cookie, "/api/department-transfers/incoming");
    expect(incoming.status).toBe(200);
    expect(incoming.body.requests).toEqual([expect.objectContaining({ id, summary })]);
    const detail = await get(f.desk.cookie, `/api/department-transfers/${id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.request.summary).toEqual(summary);
    expect(
      await post(f.desk.cookie, resolutionPath(id, "accept"), { revision: 0, zoneId: f.bz }),
    ).toMatchObject({ status: 200 });
    for (const source of [f.source, await login(f.sourceProfile)]) {
      for (const path of [requestPath(f.tab), "/api/department-transfers/sent"]) {
        const history = await get(source.cookie, path);
        expect(history.status).toBe(200);
        expect(history.body.requests).toEqual([
          expect.objectContaining({ id, status: "accepted", summary }),
        ]);
        expect(history.body.requests[0]).not.toHaveProperty("lines");
      }
      expect(await get(source.cookie, `/api/working-orders/${f.tab}/lines`)).toMatchObject({
        status: 403,
      });
      expect(await get(source.cookie, `/api/department-transfers/${id}`)).toMatchObject({
        status: 403,
        body: { error: { code: "department_transfer.not_allowed", params: {} } },
      });
    }
  });

  it("names the recorded preparation station even after it is switched off", async () => {
    const f = await ready();
    f.tab = await counterOrder(v, "Burger");
    await withTransaction(suite.db, (tx) => retargetOrderServiceContext(tx, f.tab, f.az));
    await placeOrder(
      { admission: testTradingAdmission(), db: suite.db, backend: v.backend, clock: v.clock },
      requestCfg(v.cfg, f.source),
      f.tab,
      personId,
    );
    const id = await pending(f);
    const [ticket] = await ticketItemsWithBill(suite.db).where(
      eq(workingOrderLines.workingOrderId, f.tab),
    );
    const [station] = await suite.db
      .select()
      .from(kitchenStations)
      .where(eq(kitchenStations.id, ticket!.stationId));
    await suite.db
      .update(kitchenStations)
      .set({ name: "Deli grill", active: false })
      .where(eq(kitchenStations.id, ticket!.stationId));
    try {
      const detail = await get(f.desk.cookie, `/api/department-transfers/${id}`);
      expect(detail.status).toBe(200);
      expect(detail.body.outstandingWork).toEqual([
        expect.objectContaining({
          id: ticket!.id,
          stationId: ticket!.stationId,
          stationName: "Deli grill",
        }),
      ]);
      expect((await state(f.tab)).requests[0]!.status).toBe("pending");
    } finally {
      await suite.db
        .update(kitchenStations)
        .set({ name: station!.name, active: station!.active })
        .where(eq(kitchenStations.id, ticket!.stationId));
    }
  });

  const HELD_AND_READY = { ordered: 2, unsent: 0, held: 1, waiting: 0, ready: 1 };
  it("allows a paid Counter request only once every dish has been sent", async () => {
    const f = await ready();
    await inTx(v, (tx) => setZoneSalePolicyOverride(tx, f.az, "orderStart", "counter"));
    const heldId = await heldAndReady(f);
    await paySavedBillInCash(
      { ...v, admission: testTradingAdmission() },
      v.cfg,
      operator,
      f.tab,
      "100.00",
    );
    const dishes = async () =>
      (await get(f.source.cookie, `/api/working-orders/${f.tab}/lines`)).body;
    expect(await dishes()).toMatchObject({ settled: true, transferableFood: false });
    expect((await state(f.tab)).tab!.status).toBe("settled");
    expect(
      (await post(f.source.cookie, requestPath(f.tab), { destinationDepartmentId: f.b })).body,
    ).toMatchObject({ error: { code: "department_transfer.tab_unavailable" } });
    await suite.db
      .update(ticketItems)
      .set({ requestedAt: new Date().toISOString(), firedAt: new Date().toISOString() })
      .where(eq(ticketItems.id, heldId));
    expect(await dishes()).toMatchObject({ transferableFood: true });
    const id = await pending(f);
    const before = await state(f.tab);
    await suite.db
      .update(workingOrderLines)
      .set({ servedQuantity: 1000 })
      .where(eq(workingOrderLines.workingOrderId, f.tab));
    expect(await dishes()).toMatchObject({ transferableFood: false });
    const result = await post(f.desk.cookie, resolutionPath(id, "accept"), {
      revision: before.tab!.revision,
      zoneId: f.bz,
      tableId: await v.table(randomUUID(), f.bz),
    });
    expect(result.body).toMatchObject({ error: { code: "department_transfer.tab_unavailable" } });
    expect(await state(f.tab)).toEqual(before);
  });

  /** Points `f.tab` at a new placed tab in the source zone: a held Burger and a ready Paella. */
  async function heldAndReady(f: Awaited<ReturnType<typeof ready>>) {
    f.tab = await counterOrder(v, "Burger", "Paella");
    await withTransaction(suite.db, (tx) => retargetOrderServiceContext(tx, f.tab, f.az));
    await placeOrder(
      { admission: testTradingAdmission(), db: suite.db, backend: v.backend, clock: v.clock },
      requestCfg(v.cfg, f.source),
      f.tab,
      personId,
    );
    const items = await suite.db
      .select({ id: ticketItems.id, name: workingOrderLines.name })
      .from(ticketItems)
      .innerJoin(workingOrderLines, eq(workingOrderLines.id, ticketItems.workingOrderLineId))
      .where(eq(workingOrderLines.workingOrderId, f.tab));
    expect(items.map((item) => item.name).sort()).toEqual(["Burger", "Paella"]);
    for (const item of items)
      await suite.db
        .update(ticketItems)
        .set(item.name === "Burger" ? { requestedAt: null, firedAt: null } : { state: "ready" })
        .where(eq(ticketItems.id, item.id));
    return items.find((item) => item.name === "Burger")!.id;
  }
  const rowOf = (body: { requests: { id: string }[] }, id: string) =>
    body.requests.find((row) => row.id === id);

  it("carries counts for the tab's dishes on the receiving desk's incoming row", async () => {
    const f = await ready();
    await heldAndReady(f);
    const id = await pending(f);
    const incoming = await get(f.desk.cookie, "/api/department-transfers/incoming");
    expect(incoming.status).toBe(200);
    expect(rowOf(incoming.body, id)).toMatchObject({ counts: HELD_AND_READY });
  });

  it("carries counts on the source's sent and per-tab rows while pending and after a decline", async () => {
    const f = await ready();
    await heldAndReady(f);
    const id = await pending(f);
    for (const path of [requestPath(f.tab), "/api/department-transfers/sent"]) {
      const history = await get(f.source.cookie, path);
      expect(history.status).toBe(200);
      expect(rowOf(history.body, id)).toMatchObject({ status: "pending", counts: HELD_AND_READY });
    }
    expect(
      await post(f.desk.cookie, resolutionPath(id, "decline"), { reason: "Desk closing" }),
    ).toMatchObject({ status: 200 });
    for (const path of [requestPath(f.tab), "/api/department-transfers/sent"]) {
      const history = await get(f.source.cookie, path);
      expect(rowOf(history.body, id)).toMatchObject({ status: "declined", counts: HELD_AND_READY });
    }
  });

  it("drops counts from the source's rows once another department accepts the tab", async () => {
    const f = await ready();
    await heldAndReady(f);
    const id = await pending(f);
    expect(
      await post(f.desk.cookie, resolutionPath(id, "accept"), { revision: 0, zoneId: f.bz }),
    ).toMatchObject({ status: 200 });
    for (const path of [requestPath(f.tab), "/api/department-transfers/sent"]) {
      const history = await get(f.source.cookie, path);
      expect(history.status).toBe(200);
      const row = rowOf(history.body, id);
      expect(row).toMatchObject({ status: "accepted" });
      expect(row).not.toHaveProperty("counts");
      expect(row).not.toHaveProperty("lines");
    }
    for (const path of [
      "/api/department-transfers/incoming",
      requestPath(f.tab),
      "/api/department-transfers/sent",
    ]) {
      const listed = await get(f.desk.cookie, path);
      expect(listed.status).toBe(200);
      expect(rowOf(listed.body, id)).toBeUndefined();
    }
  });

  it("drops counts from the source's rows once accepted, though the tab's zone moves into the source's zones", async () => {
    const f = await ready();
    await heldAndReady(f);
    const id = await pending(f);
    expect(
      await post(f.desk.cookie, resolutionPath(id, "accept"), { revision: 0, zoneId: f.bz }),
    ).toMatchObject({ status: 200 });
    await withTransaction(suite.db, async (tx) => {
      const fallback = await createServiceZone(tx, {
        name: "Receiving fallback",
        departmentId: f.b,
      });
      for (const profileId of [f.deskProfile, f.otherProfile]) {
        await setProfileServiceScope(tx, profileId, {
          departmentId: f.b,
          allowedZoneIds: [fallback.id],
          startingZoneId: fallback.id,
        });
      }
      await configureZone(tx, { zoneId: f.bz, departmentId: f.a });
      await setProfileServiceScope(tx, f.sourceProfile, {
        departmentId: f.a,
        allowedZoneIds: [f.az, f.bz],
        startingZoneId: f.az,
      });
    });
    expect((await state(f.tab)).context).toMatchObject({ zoneId: f.bz, departmentId: f.b });
    for (const path of [requestPath(f.tab), "/api/department-transfers/sent"]) {
      const history = await get(f.source.cookie, path);
      expect(history.status).toBe(200);
      const row = rowOf(history.body, id);
      expect(row).toMatchObject({ status: "accepted" });
      expect(row).not.toHaveProperty("counts");
    }
  });

  it("drops counts from a sent row whose tab left the viewer's zones", async () => {
    const f = await ready();
    await heldAndReady(f);
    const id = await pending(f);
    const before = await get(f.source.cookie, "/api/department-transfers/sent");
    expect(rowOf(before.body, id)).toMatchObject({ counts: HELD_AND_READY });
    await withTransaction(suite.db, (tx) => retargetOrderServiceContext(tx, f.tab, f.hidden));
    const after = await get(f.source.cookie, "/api/department-transfers/sent");
    expect(after.status).toBe(200);
    const row = rowOf(after.body, id);
    expect(row).toMatchObject({ status: "pending" });
    expect(row).not.toHaveProperty("counts");
  });

  it("reads counts in the same statements for two rows as for one on each route", async () => {
    const f = await ready();
    await heldAndReady(f);
    const first = await pending(f);
    const firstTab = f.tab;
    const routes = [
      { cookie: f.desk.cookie, path: "/api/department-transfers/incoming" },
      { cookie: f.source.cookie, path: requestPath(firstTab) },
      { cookie: f.source.cookie, path: "/api/department-transfers/sent" },
    ];
    const statements = async () => {
      const counted = [];
      for (const route of routes) {
        await get(route.cookie, route.path);
        const prepare = vi.spyOn(DatabaseSync.prototype, "prepare");
        try {
          const listed = await get(route.cookie, route.path);
          expect(listed.status).toBe(200);
          const rows = listed.body.requests as { counts?: unknown }[];
          expect(rows.every((row) => row.counts !== undefined)).toBe(true);
          counted.push({ rows: rows.length, statements: prepare.mock.calls.length });
        } finally {
          prepare.mockRestore();
        }
      }
      return counted;
    };
    const one = await statements();
    expect(
      await post(f.desk.cookie, resolutionPath(first, "decline"), { reason: "Desk closing" }),
    ).toMatchObject({ status: 200 });
    f.tab = firstTab;
    await pending(f);
    await heldAndReady(f);
    await pending(f);
    const two = await statements();

    expect(one.map((route) => route.rows)).toEqual([1, 1, 1]);
    expect(two.map((route) => route.rows)).toEqual([2, 2, 3]);
    expect(two.map((route) => route.statements)).toEqual(one.map((route) => route.statements));
  });
});

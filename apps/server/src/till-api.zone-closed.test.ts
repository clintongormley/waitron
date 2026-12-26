import { TORTE } from "./testing/venue-dessert.js";
import { seedBusinessDay } from "@waitron/db/testing/seed.js";
import { oneBill, observedRelocationSender } from "./testing/table-action-fixture.js";
import { readBillEditState } from "./bill-editing.js";
import { getBillBalance } from "./bill-balance.js";
import { observedGroupSender } from "./testing/group-composition-fixture.js";
import { observedBillActionBody } from "./testing/bill-action-fixture.js";
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  activityLog,
  departments,
  deviceProfiles,
  devices,
  parties,
  partyTables,
  workingOrders,
  workingOrderLines,
  withTransaction,
  floorZones,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import {
  configureZone,
  createServiceZone,
  menuPeriods,
  replaceMenuWeek,
  replaceZoneClosedWeek,
  saveMenuPeriod,
} from "@waitron/venue-service";
import { createExtraList, createMenu, createProduct, writeProductModifiers } from "@waitron/menu";
import { createTable } from "./testing/live-table.js";
import { publishWorkingMenu } from "./testing/publish-menu.js";
import { createOpenOrder } from "./working-order-open.js";
import { tableSnapshot } from "./testing/table-snapshot.js";
import { provisionBillVenue, send as rawGroupSend, type BillVenue } from "./testing/bill-venue.js";
import { withoutRefundNeeds } from "./testing/refund-advice.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});
const at = (time: string) => vi.setSystemTime(new Date(`2026-10-05T${time}:00+02:00`));
afterEach(() => vi.useRealTimers());

async function venue() {
  at("23:00");
  const v = await provisionBillVenue(suite.db);
  await withTransaction(suite.db, async (tx) => {
    await seedBusinessDay(tx, { dayCutover: "06:00" });
    const [policy] = await tx.select().from(floorZones).where(eq(floorZones.id, v.zoneId));
    const [period] = await tx
      .select()
      .from(menuPeriods)
      .where(
        and(eq(menuPeriods.departmentId, policy!.departmentId), eq(menuPeriods.name, "Always")),
      );
    await replaceMenuWeek(
      tx,
      policy!.departmentId,
      [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
        weekday,
        slots: [{ periodId: period!.id, startsAt: "06:00", endsAt: "06:00" }],
      })),
      new Date(),
      1,
    );
    await replaceZoneClosedWeek(
      tx,
      v.zoneId,
      [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
        weekday,
        ranges: [{ startsAt: "23:30", endsAt: "06:00" }],
      })),
      1,
      new Date(),
    );
  });
  return v;
}
const request = (v: BillVenue, method: string, path: string, body?: unknown) =>
  send(v.app, v.cookie, method, path, body);
const line = (v: BillVenue) => ({ menuItemId: v.offerFor("Small beer"), quantity: "1" });
const refused = (v: BillVenue, closesAt = "23:30") => ({
  status: 409,
  json: {
    code: "service_zone.closed",
    params: { zoneId: v.zoneId, closedZoneName: "Test tables", closesAt },
  },
});
async function endMenuDuringClosure(v: BillVenue) {
  return withTransaction(suite.db, async (tx) => {
    const [zone] = await tx.select().from(floorZones).where(eq(floorZones.id, v.zoneId));
    const [ended] = await tx
      .select()
      .from(menuPeriods)
      .where(and(eq(menuPeriods.departmentId, zone!.departmentId), eq(menuPeriods.name, "Always")));
    const menu = await createMenu(tx, { name: "Late service" });
    const active = await saveMenuPeriod(tx, zone!.departmentId, {
      name: "Late service",
      menuId: menu.id,
      staffMenuIds: [],
    });
    await replaceMenuWeek(
      tx,
      zone!.departmentId,
      [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
        weekday,
        slots: [
          { periodId: ended!.id, startsAt: "21:00", endsAt: "23:30" },
          { periodId: active.id, startsAt: "23:30", endsAt: "01:00" },
        ],
      })),
      new Date(),
      1,
    );
    return ended!;
  });
}
async function table(v: BillVenue) {
  return withTransaction(suite.db, (tx) =>
    createTable(tx, { label: randomUUID(), zoneId: v.zoneId }),
  );
}
async function seat(v: BillVenue) {
  const t = await table(v);
  const answer = await request(v, "POST", `/api/tables/${t.id}/seat`, {});
  expect(answer.status).toBe(200);
  return answer.json as { partyId: string; tabId: string; revision: number };
}
async function park(v: BillVenue) {
  const id = randomUUID();
  expect(
    (
      await request(v, "POST", "/api/working-orders", {
        dining: "eat_in",
        id,
        zoneId: v.zoneId,
        lines: [line(v)],
      })
    ).status,
  ).toBe(200);
  return id;
}
async function orderRows() {
  return suite.db.select().from(workingOrders);
}

const closedZoneActivity = () =>
  suite.db
    .select({
      subjectId: activityLog.subjectId,
      personId: activityLog.personId,
      data: activityLog.data,
    })
    .from(activityLog)
    .where(eq(activityLog.kind, "zone.closed_action_confirmed"));

describe("closed zones take no new service", () => {
  it("after department hours, permits seating and asks for a late-send confirmation", async () => {
    const v = await venue();
    const period = await withTransaction(suite.db, async (tx) => {
      const [zone] = await tx.select().from(floorZones).where(eq(floorZones.id, v.zoneId));
      const [period] = await tx
        .select()
        .from(menuPeriods)
        .where(
          and(eq(menuPeriods.departmentId, zone!.departmentId), eq(menuPeriods.name, "Always")),
        );
      await replaceMenuWeek(
        tx,
        zone!.departmentId,
        [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
          weekday,
          slots: [{ periodId: period!.id, startsAt: "21:00", endsAt: "23:00" }],
        })),
        new Date(),
        1,
      );
      await replaceZoneClosedWeek(
        tx,
        v.zoneId,
        [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
          weekday,
          ranges: [{ startsAt: "22:00", endsAt: "05:00" }],
        })),
        1,
        new Date(),
      );
      return period!;
    });
    at("21:30");
    expect(
      (
        await request(v, "POST", "/api/working-orders", {
          dining: "eat_in",
          id: randomUUID(),
          zoneId: v.zoneId,
          lines: [line(v)],
        })
      ).status,
    ).toBe(200);
    at("22:30");
    const duringClosure = await orderRows();
    expect(
      await request(v, "POST", "/api/working-orders", {
        dining: "eat_in",
        id: randomUUID(),
        zoneId: v.zoneId,
        lines: [line(v)],
        lateSend: { menuIds: [period.menuId] },
      }),
    ).toEqual(refused(v, "22:00"));
    expect(await orderRows()).toEqual(duringClosure);
    vi.setSystemTime(new Date("2026-10-06T00:30:00+02:00"));
    await seat(v);
    const before = await orderRows();
    const answer = await request(v, "POST", "/api/working-orders", {
      dining: "eat_in",
      id: randomUUID(),
      zoneId: v.zoneId,
      lines: [line(v)],
    });
    expect(answer.status).toBe(409);
    expect(answer.json).toMatchObject({
      code: "menu_period.ended",
      params: {
        menus: [{ menuId: period.menuId, periodName: "Always" }],
        menuItemIds: [v.offerFor("Small beer")],
        needsManager: false,
      },
    });
    expect(await orderRows()).toEqual(before);
    const id = randomUUID();
    const confirmed = await request(v, "POST", "/api/working-orders", {
      dining: "eat_in",
      id,
      zoneId: v.zoneId,
      lines: [line(v)],
      lateSend: { menuIds: [period.menuId] },
    });
    expect(confirmed, JSON.stringify(confirmed.json)).toMatchObject({ status: 200 });
    const after = await orderRows();
    expect(after).toHaveLength(before.length + 1);
    expect(after.find((row) => row.id === id)).toMatchObject({ id, status: "open" });

    const paidId = randomUUID();
    const paymentPath = `/api/working-orders/${paidId}/payments`;
    const basket = { zoneId: v.zoneId, lines: [line(v)] };
    const payment = {
      submissionId: randomUUID(),
      kind: "share",
      shareOf: 1,
      method: "cash",
      tendered: "5.00",
      dining: "eat_in",
    };
    expect(await request(v, "POST", paymentPath, { ...payment, basket })).toMatchObject({
      status: 409,
      json: { code: "menu_period.ended" },
    });
    expect(await orderRows()).toEqual(after);
    expect(
      await request(v, "POST", paymentPath, {
        ...payment,
        basket: { ...basket, lateSend: { menuIds: [period.menuId] } },
      }),
    ).toMatchObject({ status: 200, json: { invoice: { total: "3.00" } } });
  });

  it("asks to seat at the start of a closure and writes a party only after confirmation", async () => {
    const v = await venue();
    at("23:29");
    await seat(v);
    const t = await table(v);
    const before = await orderRows();
    const beforeParties = await suite.db.select().from(parties);
    at("23:30");
    const route = `/api/tables/${t.id}/seat`;
    const question = {
      status: 409,
      json: {
        code: "service_zone.closed",
        params: { zoneId: v.zoneId, closedZoneName: "Test tables", closesAt: "23:30" },
      },
    };
    expect(await request(v, "POST", route, { guestCount: 3 })).toEqual(question);
    expect(await request(v, "POST", route, { guestCount: 3, closedZoneId: randomUUID() })).toEqual(
      question,
    );
    expect(await orderRows()).toEqual(before);
    expect(await suite.db.select().from(parties)).toEqual(beforeParties);

    const confirmed = await request(v, "POST", route, { guestCount: 3, closedZoneId: v.zoneId });
    expect(confirmed, JSON.stringify(confirmed.json)).toMatchObject({ status: 200 });
    const { partyId, tabId } = confirmed.json as { partyId: string; tabId: string };
    const ordersAfter = await orderRows();
    expect(ordersAfter).toHaveLength(before.length + 1);
    expect(ordersAfter.find((order) => order.id === tabId)).toMatchObject({ partyId });
    const partiesAfter = await suite.db.select().from(parties);
    expect(partiesAfter).toHaveLength(beforeParties.length + 1);
    expect(partiesAfter.find((party) => party.id === partyId)).toMatchObject({ guestCount: 3 });
    expect(await closedZoneActivity()).toEqual([
      {
        subjectId: v.zoneId,
        personId: v.operatorId,
        data: { closesAt: "23:30" },
      },
    ]);
  });

  it("refuses to park or pay a new order in a closed zone without writing it", async () => {
    const v = await venue();
    const before = await orderRows();
    const basket = { zoneId: v.zoneId, lines: [line(v)] };
    at("23:45");
    expect(
      await request(v, "POST", "/api/working-orders", {
        id: randomUUID(),
        ...basket,
        dining: "eat_in",
      }),
    ).toEqual(refused(v));
    expect(await orderRows()).toEqual(before);
    expect(
      await request(v, "POST", `/api/working-orders/${randomUUID()}/payments`, {
        submissionId: randomUUID(),
        kind: "share",
        shareOf: 1,
        method: "cash",
        tendered: "3.00",
        dining: "eat_in",
        basket,
      }),
    ).toEqual(refused(v));
    expect(await orderRows()).toEqual(before);
  });

  it("refuses to create an order for a delivery table in a closed zone", async () => {
    const v = await venue();
    const t = await table(v);
    const [counter] = await suite.db
      .select({ id: floorZones.id })
      .from(floorZones)
      .where(eq(floorZones.isCounterDefault, true));
    const before = await orderRows();
    at("23:45");
    await expect(
      withTransaction(suite.db, (tx) =>
        createOpenOrder(tx, v.cfg, randomUUID(), [], null, {
          zoneId: counter!.id,
          deliveryTableId: t.id,
          dining: "eat_in",
        }),
      ),
    ).rejects.toMatchObject(refused(v).json);
    expect(await orderRows()).toEqual(before);
  });

  it.each(["zone only", "zone and period"])(
    "takes a confirmed Counter payment once for %s",
    async (reason) => {
      const v = await venue();
      const period = reason === "zone and period" ? await endMenuDuringClosure(v) : undefined;
      const route = `/api/working-orders/${randomUUID()}/payments`;
      const payment = {
        submissionId: randomUUID(),
        kind: "share",
        shareOf: 1,
        method: "cash",
        tendered: "3.00",
        dining: "eat_in",
        basket: { zoneId: v.zoneId, lines: [line(v)] },
      };
      at("23:45");
      const refusal = refused(v);
      expect(await request(v, "POST", route, payment)).toMatchObject(
        period === undefined
          ? refusal
          : {
              ...refusal,
              json: {
                ...refusal.json,
                params: {
                  ...refusal.json.params,
                  lateSend: {
                    menus: [{ menuId: period.menuId, closedMenuPeriodName: "Always" }],
                    menuItemIds: [line(v).menuItemId],
                  },
                },
              },
            },
      );
      const confirmed = await request(v, "POST", route, {
        ...payment,
        basket: {
          ...payment.basket,
          closedZoneId: v.zoneId,
          ...(period === undefined ? {} : { lateSend: { menuIds: [period.menuId] } }),
        },
      });
      expect(confirmed).toMatchObject({ status: 200, json: { outcome: "received" } });
      expect(await request(v, "POST", route, payment)).toEqual(withoutRefundNeeds(confirmed));
      expect(await closedZoneActivity()).toEqual([
        { subjectId: v.zoneId, personId: v.operatorId, data: { closesAt: "23:30" } },
      ]);
    },
  );

  it("names the late dish's stations in the combined refusal as the late-dish refusal does", async () => {
    const v = await venue();
    const period = await endMenuDuringClosure(v);
    const route = `/api/working-orders/${randomUUID()}/payments`;
    const payment = {
      submissionId: randomUUID(),
      kind: "share",
      shareOf: 1,
      method: "cash",
      tendered: "3.00",
      dining: "eat_in",
      basket: { zoneId: v.zoneId, lines: [line(v)] },
    };
    at("23:45");
    const late = await request(v, "POST", route, {
      ...payment,
      basket: { ...payment.basket, closedZoneId: v.zoneId },
    });
    expect(late).toMatchObject({
      status: 409,
      json: { code: "menu_period.ended", params: { timeZone: "Europe/Madrid" } },
    });
    const { stations } = (late.json as { params: { stations: { stationId: string | null }[] } })
      .params;
    expect(stations).toEqual([
      {
        stationId: expect.any(String),
        name: expect.any(String),
        stoppedAt: expect.any(String),
        menuItemIds: [line(v).menuItemId],
      },
    ]);
    const combined = { json: { params: { lateSend: { stations, timeZone: "Europe/Madrid" } } } };
    expect(await request(v, "POST", route, payment)).toMatchObject(combined);
    const otherStation = {
      ...payment,
      basket: { ...payment.basket, lateSend: { menuIds: [period.menuId], stationIds: [v.zoneId] } },
    };
    expect(await request(v, "POST", route, otherStation)).toMatchObject(combined);
    const agreed = {
      ...payment,
      basket: {
        ...payment.basket,
        closedZoneId: v.zoneId,
        lateSend: { menuIds: [period.menuId], stationIds: [stations[0]!.stationId] },
      },
    };
    expect(await request(v, "POST", route, agreed)).toMatchObject({
      status: 200,
      json: { outcome: "received" },
    });
  });

  it("waits for the zone answer before asking the reader to charge a Counter order", async () => {
    const v = await venue();
    const route = `/api/working-orders/${randomUUID()}/payments`;
    const payment = {
      submissionId: randomUUID(),
      kind: "share",
      shareOf: 1,
      method: "card",
      entry: "reader",
      dining: "eat_in",
      basket: { zoneId: v.zoneId, lines: [line(v)] },
    };
    at("23:45");
    expect(await request(v, "POST", route, payment)).toEqual(refused(v));
    expect(v.card.collectCalls).toHaveLength(0);
    expect(
      await request(v, "POST", route, {
        ...payment,
        basket: { ...payment.basket, closedZoneId: v.zoneId },
      }),
    ).toMatchObject({ status: 200 });
    expect(v.card.collectCalls).toHaveLength(1);
  });

  it("parks the same Counter order for the payment screen after the waiter confirms", async () => {
    const v = await venue();
    const route = "/api/working-orders";
    const basket = { id: randomUUID(), dining: "eat_in", zoneId: v.zoneId, lines: [line(v)] };
    at("23:45");
    expect(await request(v, "POST", route, basket)).toEqual(refused(v));
    expect(await request(v, "POST", route, { ...basket, closedZoneId: v.zoneId })).toMatchObject({
      status: 200,
      json: { id: basket.id },
    });
    expect(await closedZoneActivity()).toEqual([
      { subjectId: v.zoneId, personId: v.operatorId, data: { closesAt: "23:30" } },
    ]);
  });

  it("takes payment for a raised Counter quantity only after the waiter confirms", async () => {
    const v = await venue();
    const id = await park(v);
    const [saved] = await suite.db
      .select()
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, id));
    const route = `/api/working-orders/${id}/payments`;
    const payment = {
      submissionId: randomUUID(),
      kind: "share",
      shareOf: 1,
      method: "cash",
      tendered: "15.00",
      dining: "eat_in",
      basket: {
        revision: 0,
        zoneId: v.zoneId,
        lines: [{ ...line(v), workingOrderLineId: saved!.id, quantity: "2" }],
      },
    };
    at("23:45");
    expect(await request(v, "POST", route, payment)).toEqual(refused(v));
    expect(
      await request(v, "POST", route, {
        ...payment,
        basket: { ...payment.basket, closedZoneId: v.zoneId },
      }),
    ).toMatchObject({ status: 200, json: { outcome: "received" } });
    expect(await closedZoneActivity()).toEqual([
      { subjectId: v.zoneId, personId: v.operatorId, data: { closesAt: "23:30" } },
    ]);
  });

  it("reports the half-open closure on the zones read", async () => {
    const v = await venue();
    for (const [time, closed] of [
      ["23:29", false],
      ["23:30", true],
      ["23:45", true],
      ["06:00", false],
    ] as const) {
      at(time);
      const answer = await request(v, "GET", "/api/zones");
      expect(answer.status).toBe(200);
      expect(answer.json).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id: v.zoneId, closed, closesAt: "23:30" }),
        ]),
      );
    }
  });

  it("lists a floor zone of an inactive department with a null closing time", async () => {
    const v = await venue();
    at("23:45");
    const before = await request(v, "GET", "/api/zones");
    expect(before.status).toBe(200);
    expect(before.json).toContainEqual(
      expect.objectContaining({ id: v.zoneId, closed: true, closesAt: "23:30" }),
    );
    await withTransaction(suite.db, async (tx) => {
      const [device] = await tx
        .select({ profileId: devices.deviceProfileId })
        .from(devices)
        .where(eq(devices.id, v.deviceId));
      await tx
        .update(deviceProfiles)
        .set({ orderDepartmentId: null, orderStartingZoneId: null, orderZoneIds: null })
        .where(eq(deviceProfiles.id, device!.profileId));
      const [zone] = await tx
        .select({ departmentId: floorZones.departmentId })
        .from(floorZones)
        .where(eq(floorZones.id, v.zoneId));
      await tx
        .update(departments)
        .set({ active: false })
        .where(eq(departments.id, zone!.departmentId));
    });
    const answer = await request(v, "GET", "/api/zones");
    expect(answer.status).toBe(200);
    expect(answer.json).toContainEqual(
      expect.objectContaining({ id: v.zoneId, closed: false, closesAt: null, serviceMode: null }),
    );
  });
});

describe("existing service in a closed zone", () => {
  it.each(["new line", "quantity"])(
    "refuses a %s on a stored bill without changing its rows",
    async (change) => {
      const v = await venue();
      const id = await park(v);
      const before = await request(v, "GET", `/api/working-orders/${id}`);
      at("23:45");
      const answer =
        change === "quantity"
          ? await request(v, "PUT", `/api/working-orders/${id}/lines/1`, {
              portionLineNos: [],
              revision: before.json.revision,
              quantity: "2",
            })
          : await request(v, "PUT", `/api/working-orders/${id}`, {
              dining: "eat_in",
              revision: before.json.revision,
              zoneId: v.zoneId,
              lines: [
                ...(
                  before.json.lines as {
                    workingOrderLineId: string;
                    menuItemId: string;
                    quantity: string;
                  }[]
                ).map((l) => ({
                  workingOrderLineId: l.workingOrderLineId,
                  menuItemId: l.menuItemId,
                  quantity: l.quantity,
                })),
                line(v),
              ],
            });
      expect(answer).toEqual(refused(v));
      expect(await request(v, "GET", `/api/working-orders/${id}`)).toEqual(before);
    },
  );

  it("adds the requested quantity after confirming the bill's closed zone", async () => {
    const v = await venue();
    const id = await park(v);
    const before = await request(v, "GET", `/api/working-orders/${id}`);
    at("23:45");
    const changed = await request(v, "PUT", `/api/working-orders/${id}/lines/1`, {
      portionLineNos: [],
      revision: before.json.revision,
      quantity: "2",
      closedZoneId: v.zoneId,
    });
    expect(changed, JSON.stringify(changed.json)).toMatchObject({ status: 200 });
    const after = await request(v, "GET", `/api/working-orders/${id}`);
    expect(after.json.lines).toMatchObject([{ quantity: "1.000" }, { quantity: "1.000" }]);
    expect(await closedZoneActivity()).toMatchObject([
      { personId: v.operatorId, subjectId: v.zoneId },
    ]);
  });

  it("keeps a stored note editable", async () => {
    const v = await venue();
    const id = await park(v);
    const before = await request(v, "GET", `/api/working-orders/${id}`);
    at("23:45");
    expect(
      (
        await request(v, "PUT", `/api/working-orders/${id}/lines/1`, {
          portionLineNos: [],
          revision: before.json.revision,
          note: "No ice",
        })
      ).status,
    ).toBe(200);
    expect(
      await suite.db
        .select({ note: workingOrderLines.note, quantity: workingOrderLines.quantity })
        .from(workingOrderLines)
        .where(eq(workingOrderLines.workingOrderId, id)),
    ).toEqual([{ note: "No ice", quantity: 1000 }]);
  });

  it("adds an extra to a dish sent before its period ended", async () => {
    const v = await venue();
    const offers = (await request(v, "GET", `/api/service-zones/${v.zoneId}/offers`)).json
      .offers as { id: string; productId: string; menuId: string }[];
    const smallBeer = offers.find((offer) => offer.id === v.offerFor("Small beer"))!;
    const extras = await withTransaction(suite.db, async (tx) => {
      const [zone] = await tx.select().from(floorZones).where(eq(floorZones.id, v.zoneId));
      const [period] = await tx
        .select()
        .from(menuPeriods)
        .where(
          and(eq(menuPeriods.departmentId, zone!.departmentId), eq(menuPeriods.name, "Always")),
        );
      const nightMenu = (await createMenu(tx, { name: "Night" })).id;
      await publishWorkingMenu(tx, nightMenu);
      const night = await saveMenuPeriod(tx, zone!.departmentId, {
        name: "Night",
        menuId: nightMenu,
        staffMenuIds: [],
      });
      // The department stays open past the Always period, so the zone's 23:30 closure applies.
      await replaceMenuWeek(
        tx,
        zone!.departmentId,
        [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
          weekday,
          slots: [
            { periodId: period!.id, startsAt: "21:00", endsAt: "23:00" },
            { periodId: night.id, startsAt: "23:00", endsAt: "06:00" },
          ],
        })),
        new Date(),
        1,
      );
      const lemon = await createProduct(tx, {
        categoryId: null,
        name: "Lemon",
        pricingUnit: "each",
        unitPrice: "0.20",
      });
      const list = await createExtraList(
        tx,
        {
          name: "Garnish",
          minPicks: 0,
          maxPicks: null,
          items: [{ productId: lemon.id, maxQuantity: 1, price: "0.20" }],
        },
        v.cfg.locale,
      );
      await writeProductModifiers(tx, smallBeer.productId, [{ kind: "extras", id: list.id }]);
      await publishWorkingMenu(tx, smallBeer.menuId);
      return [{ listId: list.id, picks: [{ productId: lemon.id, quantity: 1 }] }];
    });
    at("22:30");
    const seated = await seat(v);
    expect(
      (
        await request(v, "POST", `/api/parties/${seated.partyId}/groups`, {
          submissionId: randomUUID(),
          expectedPartyRevision: seated.revision,
          allergy: { party: { answer: "none", guests: [] }, ticks: [] },
          groups: [{ lines: [line(v)], release: "fire" }],
        })
      ).status,
    ).toBe(200);
    at("23:45");
    const addLemon = async (lateSend?: { menuIds: string[] }) =>
      request(v, "PUT", `/api/working-orders/${seated.tabId}/lines/1`, {
        portionLineNos: [],
        revision: (await request(v, "GET", `/api/working-orders/${seated.tabId}`)).json.revision,
        expectedEdit: await withTransaction(suite.db, (tx) => readBillEditState(tx, seated.tabId)),
        extras,
        ...(lateSend === undefined ? {} : { lateSend }),
      });
    expect(await addLemon()).toMatchObject({
      status: 409,
      json: { code: "menu_period.ended", params: { menuItemIds: [smallBeer.id] } },
    });
    expect((await addLemon({ menuIds: [smallBeer.menuId] })).status).toBe(200);
    expect(
      await suite.db
        .select({ id: workingOrderLines.id })
        .from(workingOrderLines)
        .where(eq(workingOrderLines.workingOrderId, seated.tabId)),
    ).toHaveLength(2);
  });

  it("takes payment for a stored order", async () => {
    const v = await venue();
    const id = await park(v);
    at("23:45");
    expect(
      (
        await request(v, "POST", `/api/working-orders/${id}/payments`, {
          submissionId: randomUUID(),
          kind: "share",
          shareOf: 1,
          method: "cash",
          tendered: "3.00",
          dining: "eat_in",
          basket: { lines: [] },
        })
      ).status,
    ).toBe(200);
    expect(
      await suite.db
        .select({ status: workingOrders.status })
        .from(workingOrders)
        .where(eq(workingOrders.id, id)),
    ).toEqual([{ status: "settled" }]);
  });

  it("moves a stored party bill's dishes to a new bill", async () => {
    const v = await venue();
    const seated = await seat(v);
    const added = await request(v, "POST", `/api/parties/${seated.partyId}/groups`, {
      submissionId: randomUUID(),
      expectedPartyRevision: seated.revision,
      allergy: { party: { answer: "none", guests: [] }, ticks: [] },
      groups: [
        { lines: [line(v), { menuItemId: v.offerFor(TORTE), quantity: "1" }], release: "fire" },
      ],
    });
    expect(added.status).toBe(200);
    const [party] = await suite.db.select().from(parties).where(eq(parties.id, seated.partyId));
    const [cake] = await suite.db
      .select({ id: workingOrderLines.id })
      .from(workingOrderLines)
      .where(
        and(eq(workingOrderLines.workingOrderId, seated.tabId), eq(workingOrderLines.lineNo, 2)),
      );
    at("23:45");
    const answer = await request(
      v,
      "POST",
      `/api/bills/${seated.tabId}/move-dishes`,
      await observedBillActionBody(v.db, `/api/bills/${seated.tabId}/move-dishes`, {
        partyId: seated.partyId,
        expectedPartyRevision: party!.revision,
        lineIds: [cake!.id],
        toBillId: null,
      }),
    );
    expect(answer.status).toBe(200);
    expect(
      await suite.db
        .select({ status: workingOrders.status })
        .from(workingOrders)
        .where(eq(workingOrders.id, answer.json.billId as string)),
    ).toEqual([{ status: "open" }]);
    expect(
      await suite.db
        .select({ billId: workingOrderLines.workingOrderId })
        .from(workingOrderLines)
        .where(eq(workingOrderLines.id, cake!.id)),
    ).toEqual([{ billId: answer.json.billId }]);
  });

  it("splits joined tables without admitting a new service", async () => {
    const v = await venue();
    const seated = await seat(v);
    const second = await table(v);
    expect(
      (
        await request(v, "POST", `/api/parties/${seated.partyId}/join`, {
          tableId: second.id,
          expectedPartyRevision: seated.revision,
        })
      ).status,
    ).toBe(200);
    const [party] = await suite.db.select().from(parties).where(eq(parties.id, seated.partyId));
    at("23:45");
    const answer = await request(v, "POST", `/api/parties/${seated.partyId}/split-table`, {
      tableId: second.id,
      selection: oneBill(null),
      expectedPartyRevision: party!.revision,
    });
    expect(answer.status).toBe(200);
    expect(answer.json).toMatchObject({
      partyId: expect.any(String),
      billIds: [expect.any(String)],
    });
    expect(
      await suite.db
        .select({ status: workingOrders.status })
        .from(workingOrders)
        .where(eq(workingOrders.id, (answer.json.billIds as string[])[0]!)),
    ).toEqual([{ status: "open" }]);
  });

  it("makes a new empty bill for a seated party without admitting a new service", async () => {
    const v = await venue();
    const seated = await seat(v);
    at("23:45");
    const answer = await request(v, "POST", `/api/parties/${seated.partyId}/bills`, {
      expectedPartyRevision: seated.revision,
    });
    expect(answer.status).toBe(200);
    expect(answer.json).toMatchObject({
      billId: expect.any(String),
      revision: seated.revision + 1,
    });
    expect(
      await suite.db
        .select({ status: workingOrders.status, partyId: workingOrders.partyId })
        .from(workingOrders)
        .where(eq(workingOrders.id, answer.json.billId as string)),
    ).toEqual([{ status: "open", partyId: seated.partyId }]);
  });

  it.each(["first order without a bill", "group", "handheld draft", "late draft"])(
    "checks a %s submission in a closed zone",
    async (kind) => {
      const v = await venue();
      const seated = await seat(v);
      const period = kind === "late draft" ? await endMenuDuringClosure(v) : undefined;
      await withTransaction(suite.db, async (tx) => {
        if (kind === "first order without a bill") {
          await tx
            .update(workingOrders)
            .set({ billNumber: null, billName: null })
            .where(eq(workingOrders.id, seated.tabId));
          await tx.delete(workingOrders).where(eq(workingOrders.id, seated.tabId));
        }
      });
      const before = await orderRows();
      let draft: { id: string; revision: number; lines: { id: string }[] } | undefined;
      if (kind.endsWith("draft")) {
        const saved = await request(v, "PUT", `/api/parties/${seated.partyId}/drafts`, {
          billId: seated.tabId,
          expectedEdit: await withTransaction(suite.db, (tx) =>
            readBillEditState(tx, seated.tabId),
          ),
          draftId: null,
          revision: 0,
          lines: [line(v)],
        });
        expect(saved.status).toBe(200);
        draft = (saved.json as unknown as { draft: typeof draft }).draft;
      }
      const editorBeforeRefusal = await withTransaction(suite.db, (tx) =>
        readBillEditState(tx, seated.tabId),
      );
      const [party] = await suite.db.select().from(parties).where(eq(parties.id, seated.partyId));
      at("23:45");
      const route =
        draft === undefined
          ? `/api/parties/${seated.partyId}/groups`
          : `/api/parties/${seated.partyId}/drafts/${draft.id}/submit`;
      const submissionId = randomUUID();
      const body =
        draft === undefined
          ? {
              expectedEdit: {
                billId: seated.tabId,
                editorVersion: 0,
                draftId: null,
                draftRevision: null,
              },
              submissionId,
              expectedPartyRevision: party!.revision,
              allergy: { party: { answer: "none", guests: [] }, ticks: [] },
              groups: [{ lines: [line(v)], release: "fire" }],
            }
          : {
              dining: "eat_in",
              submissionId,
              expectedPartyRevision: party!.revision,
              draftRevision: draft.revision,
              expectedEdit: await withTransaction(suite.db, (tx) =>
                readBillEditState(tx, seated.tabId),
              ),
              allergy: { party: { answer: "none", guests: [] }, ticks: [] },
              groups: [{ lineIds: draft.lines.map((l) => l.id), release: "fire" }],
            };
      const answer = await request(v, "POST", route, body);
      expect(answer).toEqual(
        kind === "first order without a bill"
          ? { status: 409, json: { code: "tab.not_open", params: { tabId: seated.tabId } } }
          : period === undefined
            ? refused(v)
            : {
                status: 409,
                json: {
                  code: "service_zone.closed",
                  params: {
                    ...refused(v).json.params,
                    lateSend: {
                      departmentId: period.departmentId,
                      menus: [{ menuId: period.menuId, closedMenuPeriodName: "Always" }],
                      menuItemIds: [line(v).menuItemId],
                      needsManager: false,
                      stations: [
                        {
                          stationId: expect.any(String),
                          name: "Cocina",
                          stoppedAt: "2026-10-05T21:30:00.000Z",
                          menuItemIds: [line(v).menuItemId],
                        },
                      ],
                      timeZone: "Europe/Madrid",
                    },
                  },
                },
              },
      );
      expect(await orderRows()).toEqual(
        before.map((row) =>
          row.id === seated.tabId
            ? {
                ...row,
                editorId: editorBeforeRefusal.editorId,
                editorVersion: editorBeforeRefusal.editorVersion,
              }
            : row,
        ),
      );
      expect(
        await suite.db
          .select({ id: workingOrders.id })
          .from(workingOrders)
          .where(eq(workingOrders.partyId, seated.partyId)),
      ).toEqual(kind === "first order without a bill" ? [] : [{ id: seated.tabId }]);
      if (draft !== undefined)
        expect((await request(v, "GET", `/api/parties/${seated.partyId}/drafts`)).json).toEqual({
          drafts: [draft],
          billEdits: [await withTransaction(suite.db, (tx) => readBillEditState(tx, seated.tabId))],
        });
      if (draft === undefined) return;
      const preview = await request(
        v,
        "GET",
        `/api/parties/${seated.partyId}/bills/${seated.tabId}/draft-preview`,
      );
      expect(preview).toMatchObject({ status: 200, json: { total: "3.00" } });
      const withPeriod = { ...body, ...(period ? { lateSend: { menuIds: [period.menuId] } } : {}) };
      expect(
        await request(v, "POST", route, { ...withPeriod, closedZoneId: randomUUID() }),
      ).toEqual(refused(v));
      expect(await closedZoneActivity()).toEqual([]);
      const confirmed = await request(v, "POST", route, { ...withPeriod, closedZoneId: v.zoneId });
      expect(confirmed, JSON.stringify(confirmed.json)).toMatchObject({ status: 200 });
      expect((await getBillBalance(v, seated.tabId, { now: new Date() })).total).toBe(
        preview.json.total,
      );
      expect(await request(v, "POST", route, body)).toEqual(confirmed);
      expect(await closedZoneActivity()).toEqual([
        { subjectId: v.zoneId, personId: v.operatorId, data: { closesAt: "23:30" } },
      ]);
      expect(
        await suite.db
          .select({ quantity: workingOrderLines.quantity })
          .from(workingOrderLines)
          .where(eq(workingOrderLines.workingOrderId, seated.tabId)),
      ).toEqual([{ quantity: 1000 }]);
    },
  );
});

describe("quoting held lines in a closed zone", () => {
  it.each(["handheld draft", "late draft"])(
    "prices a %s's given lines without confirming the closed zone, writing nothing",
    async (kind) => {
      const v = await venue();
      const seated = await seat(v);
      if (kind === "late draft") await endMenuDuringClosure(v);
      const saved = await request(v, "PUT", `/api/parties/${seated.partyId}/drafts`, {
        billId: seated.tabId,
        expectedEdit: await withTransaction(suite.db, (tx) => readBillEditState(tx, seated.tabId)),
        draftId: null,
        revision: 0,
        lines: [line(v)],
      });
      expect(saved.status).toBe(200);
      const draft = (saved.json as { draft: { lines: { id: string }[] } }).draft;
      at("23:45");
      const unquoted = await tableSnapshot(suite.db);
      expect(
        await request(
          v,
          "POST",
          `/api/parties/${seated.partyId}/bills/${seated.tabId}/draft-preview`,
          { lines: [{ ...line(v), id: draft.lines[0]!.id, quantity: "2" }] },
        ),
      ).toMatchObject({ status: 200, json: { total: "6.00" } });
      expect(await tableSnapshot(suite.db)).toEqual(unquoted);
    },
  );
});

describe("moving into closed zones", () => {
  async function moveVenue() {
    const v = await venue();
    const dining = await withTransaction(suite.db, async (tx) => {
      const [policy] = await tx.select().from(floorZones).where(eq(floorZones.id, v.zoneId));
      const zone = await createServiceZone(tx, {
        name: "Dining room",
        departmentId: policy!.departmentId,
      });
      await configureZone(tx, {
        zoneId: zone.id,
        departmentId: policy!.departmentId,
        orderStart: "table",
      });
      return zone;
    });
    return { v, dining: dining.id };
  }
  async function freeTable(zoneId: string) {
    return withTransaction(suite.db, (tx) => createTable(tx, { label: randomUUID(), zoneId }));
  }
  async function seated(v: BillVenue, zoneId: string) {
    const t = await freeTable(zoneId);
    const answer = await request(v, "POST", `/api/tables/${t.id}/seat`, {});
    expect(answer).toMatchObject({ status: 200 });
    return { tableId: t.id, ...answer.json } as {
      tableId: string;
      partyId: string;
      tabId: string;
      revision: number;
    };
  }
  async function moveRows() {
    return {
      bills: await orderRows(),
      parties: await suite.db.select().from(parties),
      tables: await suite.db.select().from(partyTables),
    };
  }
  it("confirms a draft split into a closed zone once and replays without confirmation", async () => {
    const { v, dining } = await moveVenue();
    const source = await seated(v, dining);
    const target = await freeTable(v.zoneId);
    const saved = await request(v, "PUT", `/api/parties/${source.partyId}/drafts`, {
      billId: source.tabId,
      expectedEdit: await withTransaction(suite.db, (tx) => readBillEditState(tx, source.tabId)),
      draftId: null,
      revision: 0,
      lines: [line(v)],
    });
    expect(saved.status).toBe(200);
    const { draft, edit } = saved.json as unknown as {
      draft: { id: string; lines: { id: string }[] };
      edit: unknown;
    };
    const [party] = await suite.db.select().from(parties).where(eq(parties.id, source.partyId));
    const route = `/api/parties/${source.partyId}/drafts/${draft.id}/split`;
    const body = {
      submissionId: randomUUID(),
      expectedPartyRevision: party!.revision,
      expectedEdit: edit,
      lineIds: [draft.lines[0]!.id],
      toTableId: target.id,
      otherPartyId: null,
      expectedEdits: [],
    };
    at("23:45");
    const before = await moveRows();
    expect(await request(v, "POST", route, body)).toEqual(refused(v));
    expect(await moveRows()).toEqual(before);
    const confirmed = await request(v, "POST", route, { ...body, closedZoneId: v.zoneId });
    expect(confirmed).toMatchObject({ status: 200 });
    expect(await request(v, "POST", route, body)).toEqual(confirmed);
    expect(await closedZoneActivity()).toHaveLength(1);
  });

  it.each(["free table", "held table", "counter"])(
    "moves a bill into a closed zone at a %s only after confirmation",
    async (target) => {
      const { v, dining } = await moveVenue();
      const source = await seated(v, dining);
      const holder = target === "held table" ? await seated(v, v.zoneId) : null;
      const destination = holder ?? (await freeTable(v.zoneId));
      const before = await moveRows();
      at("23:45");
      const route = `/api/bills/${source.tabId}/move`;
      const move = {
        to:
          target === "counter"
            ? { counter: { zoneId: v.zoneId } }
            : { tableId: "tableId" in destination ? destination.tableId : destination.id },
        partyId: source.partyId,
        expectedPartyRevision: source.revision,
        otherPartyId: holder?.partyId ?? null,
        ...(holder ? { expectedOtherPartyRevision: holder.revision } : {}),
      };
      expect(await request(v, "POST", route, move)).toEqual(refused(v));
      expect(await moveRows()).toEqual(before);
      expect(await request(v, "POST", route, { ...move, closedZoneId: v.zoneId })).toMatchObject({
        status: 200,
      });
      expect(await orderRows()).toEqual(
        expect.arrayContaining([expect.objectContaining({ id: source.tabId, zoneId: v.zoneId })]),
      );
      expect(await closedZoneActivity()).toEqual([
        { subjectId: v.zoneId, personId: v.operatorId, data: { closesAt: "23:30" } },
      ]);
    },
  );
  it.each(["free table", "held table", "no bill", "held table without a bill"])(
    "moves guests into a closed zone with %s only after confirmation",
    async (target) => {
      const { v, dining } = await moveVenue();
      const source = await seated(v, dining);
      const holder = target.startsWith("held table") ? await seated(v, v.zoneId) : null;
      const destination = holder ?? (await freeTable(v.zoneId));
      if (target === "no bill" || target === "held table without a bill")
        await withTransaction(suite.db, async (tx) => {
          await tx
            .update(workingOrders)
            .set({ billNumber: null, billName: null })
            .where(eq(workingOrders.id, source.tabId));
          await tx.delete(workingOrders).where(eq(workingOrders.id, source.tabId));
        });
      const before = await moveRows();
      at("23:45");
      const toTableId = "tableId" in destination ? destination.tableId : destination.id;
      const route = `/api/parties/${source.partyId}/move`;
      const move = {
        toTableId,
        expectedPartyRevision: source.revision,
        otherPartyId: holder?.partyId ?? null,
        ...(holder ? { expectedOtherPartyRevision: holder.revision } : {}),
      };
      expect(await request(v, "POST", route, move)).toEqual(refused(v));
      expect(await moveRows()).toEqual(before);
      const moved = await request(v, "POST", route, { ...move, closedZoneId: v.zoneId });
      expect(moved).toMatchObject({ status: 200 });
      expect((await moveRows()).tables).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            partyId: moved.json.partyId,
            tableId: toTableId,
            leftAt: null,
          }),
        ]),
      );
      expect(await closedZoneActivity()).toEqual([
        { subjectId: v.zoneId, personId: v.operatorId, data: { closesAt: "23:30" } },
      ]);
    },
  );
  it.each([
    ["bill", false],
    ["bill", true],
    ["guests", false],
    ["guests", true],
  ] as const)("allows %s to move with same-zone=%s", async (kind, sameZone) => {
    const { v, dining } = await moveVenue();
    const source = await seated(v, v.zoneId);
    const zoneId = sameZone ? v.zoneId : dining;
    const destination = await freeTable(zoneId);
    at("23:45");
    const answer =
      kind === "bill"
        ? await request(v, "POST", `/api/bills/${source.tabId}/move`, {
            to: { tableId: destination.id },
            partyId: source.partyId,
            expectedPartyRevision: source.revision,
            otherPartyId: null,
          })
        : await request(v, "POST", `/api/parties/${source.partyId}/move`, {
            toTableId: destination.id,
            expectedPartyRevision: source.revision,
            otherPartyId: null,
          });
    expect(answer).toMatchObject({ status: 200 });
    const [context] = await suite.db
      .select()
      .from(workingOrders)
      .where(eq(workingOrders.id, source.tabId));
    expect(context!.zoneId).toBe(zoneId);
    const links = await suite.db
      .select()
      .from(partyTables)
      .where(eq(partyTables.partyId, answer.json.partyId as string));
    expect(links.filter((row) => row.leftAt === null).map((row) => row.tableId)).toEqual([
      destination.id,
    ]);
  });
  it("replays the original result of a confirmed Counter move without the zone answer", async () => {
    const { v, dining } = await moveVenue();
    const billId = randomUUID();
    expect(
      await request(v, "POST", "/api/working-orders", {
        id: billId,
        dining: "eat_in",
        zoneId: dining,
        lines: [line(v)],
      }),
    ).toMatchObject({ status: 200 });
    const destination = await freeTable(v.zoneId);
    const move = {
      to: { tableId: destination.id },
      partyId: null,
      otherPartyId: null,
      expectedEdits: [await withTransaction(suite.db, (tx) => readBillEditState(tx, billId))],
      submissionId: randomUUID(),
      allergy: { party: { answer: "none", guests: [] }, ticks: [] },
    };
    const route = `/api/bills/${billId}/move`;
    at("23:45");
    const confirmed = await request(v, "POST", route, { ...move, closedZoneId: v.zoneId });
    expect(confirmed).toMatchObject({ status: 200, json: { billId } });
    expect(await request(v, "POST", route, move)).toEqual(confirmed);
    expect(await closedZoneActivity()).toEqual([
      { subjectId: v.zoneId, personId: v.operatorId, data: { closesAt: "23:30" } },
    ]);
  });
  it("lets a presented bill move to a closed zone, taking that zone", async () => {
    const { v, dining } = await moveVenue();
    const source = await seated(v, dining);
    const destination = await freeTable(v.zoneId);
    await withTransaction(suite.db, (tx) =>
      tx.update(workingOrders).set({ status: "placed" }).where(eq(workingOrders.id, source.tabId)),
    );
    at("23:45");
    const answer = await request(v, "POST", `/api/bills/${source.tabId}/move`, {
      to: { tableId: destination.id },
      partyId: source.partyId,
      expectedPartyRevision: source.revision,
      otherPartyId: null,
    });
    expect(answer.status).toBe(200);
    const [context] = await suite.db
      .select()
      .from(workingOrders)
      .where(eq(workingOrders.id, source.tabId));
    expect(context!.zoneId).toBe(v.zoneId);
    const links = await suite.db
      .select()
      .from(partyTables)
      .where(eq(partyTables.partyId, answer.json.partyId as string));
    expect(links.filter((row) => row.leftAt === null).map((row) => row.tableId)).toEqual([
      destination.id,
    ]);
  });
});

const send = observedGroupSender(
  () => suite.db,
  observedRelocationSender(() => suite.db, rawGroupSend),
);

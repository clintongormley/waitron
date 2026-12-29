import { advanceBills } from "./testing/advance-bills.js";
import { saleOf } from "./testing/full-invoice-give-back.js";
import { listCounterWaiting } from "./working-order-counter.js";
import { openedCorrection } from "./testing/invoice-correction.js";
import { listAdjustmentReasons } from "@waitron/adjustments";
import { printed, payInCash, reopenInPlace } from "./testing/split-after-print-fixture.js";
import { TORTE } from "./testing/venue-dessert.js";
import { sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import {
  deviceProfiles,
  devices,
  floorZones,
  sales,
  workingOrders,
  workingOrderLines,
  withFoldedPersonChanges,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedWorkingOrder } from "@waitron/db/testing/seed.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { persons, tillSessions, setProfileAdmission } from "@waitron/identity";
import { createDepartment, setProfileServiceAccess } from "@waitron/venue-service";
import { endSessionsNotAdmitted } from "./device.js";
import {
  inTx,
  seatedWith,
  send,
  placedCounterBillMovedTo,
  takeContribution,
  refundAsManager,
} from "./testing/bill-venue.js";
import {
  collect,
  contribute,
  departed,
  parked,
  parkedBy,
  placedIssuedBill,
  provisionOrderVenue,
  type OrderVenue,
} from "./testing/order-venue.js";

const store = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
let venue: OrderVenue;
beforeEach(async () => {
  venue = await provisionOrderVenue(store.db);
});
const get = (path: string, cookie = venue.cookie) => send(venue.app, cookie, "GET", path);
const paths = ["/api/bills", "/api/transactions?preset=any", "/api/find-bill/options"];
async function profileId() {
  const [device] = await inTx(venue, (tx) =>
    tx.select({ id: devices.deviceProfileId }).from(devices).where(eq(devices.id, venue.deviceId)),
  );
  return device!.id;
}
async function restrict(allowed: string[]) {
  const profile = await profileId();
  await inTx(venue, async (tx) => {
    const [zone] = await tx
      .select({ id: floorZones.departmentId })
      .from(floorZones)
      .where(eq(floorZones.id, venue.counterZone));
    await setProfileServiceAccess(tx, profile, {
      departmentId: zone!.id,
      allowedZoneIds: allowed.length ? allowed : [venue.counterZone],
      startingZoneId: allowed[0] ?? venue.counterZone,
    });
    if (allowed.length === 0)
      await tx
        .update(floorZones)
        .set({ active: false })
        .where(eq(floorZones.id, venue.counterZone));
  });
}
type Options = {
  transactionStaff: { id: string; name: string }[];
};

describe("Find a bill list routes", () => {
  it("narrows Open before counting and paging, including a reopened parked order in both states", async () => {
    const original = await placedIssuedBill(venue, TORTE);
    const reopened = await parked(venue, TORTE);
    await inTx(venue, (tx) =>
      tx
        .update(workingOrders)
        .set({ reopenedFrom: original })
        .where(eq(workingOrders.id, reopened)),
    );
    for (let n = 0; n < 50; n++) await parked(venue, "Small beer");
    const open = "/api/transactions?type=open&status=";
    expect.soft(await get(open + "parked&page=1")).toMatchObject({
      status: 200,
      json: { total: 51, rows: [{ bill: { state: "held" } }] },
    });
    expect(await get("/api/transactions?type=open&preset=yesterday")).toMatchObject({
      status: 200,
      json: { total: 0, rows: [] },
    });
    expect(await get(open + "parked&preset=yesterday")).toMatchObject({
      status: 200,
      json: { total: 0, rows: [] },
    });
    expect(await get(open + "reopened&preset=today")).toMatchObject({
      status: 200,
      json: { total: 1, rows: [{ bill: { workingOrderId: reopened } }] },
    });
  });

  it("moves a paid table bill from Paid to Reopened while it is open for changes", async () => {
    venue.db
      .run(sql`update device_profiles set capabilities = json_insert(capabilities, '$[#]', 'print-receipt')
      where id = ${await profileId()}`);
    const { tabId } = await printed(venue, await seatedWith(venue, TORTE));
    await payInCash(venue, tabId, "18.00");
    const paid = "/api/transactions?type=paid&preset=any";
    expect(await get(paid)).toMatchObject({ status: 200, json: { total: 1 } });
    expect((await reopenInPlace(venue, tabId)).status).toBe(200);
    expect.soft(await get(paid)).toMatchObject({ status: 200, json: { total: 0 } });
    expect(await get("/api/transactions?type=open&status=to-pay")).toMatchObject({
      status: 200,
      json: { total: 0 },
    });
    expect(await get("/api/transactions?type=open&status=reopened")).toMatchObject({
      status: 200,
      json: { total: 1, rows: [{ bill: { workingOrderId: tabId } }] },
    });
  });

  it("moves only sent counter orders from Preparing to Ready until handover", async () => {
    await parked(venue, TORTE);
    await seatedWith(venue, TORTE);
    const id = await placedIssuedBill(venue, "Croquettes");
    const list = (state: string) => get("/api/transactions?type=open&status=" + state);
    const found = { status: 200, json: { total: 1, rows: [{ bill: { workingOrderId: id } }] } };
    const empty = { status: 200, json: { total: 0, rows: [] } };
    expect(await list("preparing")).toMatchObject(found);
    expect(await list("ready")).toMatchObject(empty);
    venue.db.run(sql`update ticket_items set state = 'ready' where working_order_line_id in
      (select id from working_order_lines where working_order_id = ${id})`);
    expect(await list("preparing")).toMatchObject(empty);
    expect(await list("ready")).toMatchObject(found);
    await inTx(venue, (tx) =>
      tx
        .update(workingOrders)
        .set({ collectedAt: new Date().toISOString() })
        .where(eq(workingOrders.id, id)),
    );
    expect(await list("ready")).toMatchObject(empty);
    expect(await list("preparing")).toMatchObject(empty);
  });

  it("includes a sent counter dish on an open order even before placement", async () => {
    const id = await parked(venue, TORTE);
    await inTx(venue, (tx) =>
      tx
        .update(workingOrderLines)
        .set({ sentAt: new Date().toISOString() })
        .where(eq(workingOrderLines.workingOrderId, id)),
    );
    expect.soft(await get("/api/transactions?type=open&status=parked")).toMatchObject({
      status: 200,
      json: { total: 0 },
    });
    expect(await get("/api/transactions?type=open&status=ready")).toMatchObject({
      status: 200,
      json: { total: 1, rows: [{ bill: { workingOrderId: id, orderStatus: "open" } }] },
    });
  });

  it("To pay includes requests, part payments, departures and unpaid invoices only", async () => {
    const left = await departed(venue, TORTE);
    const table = await seatedWith(venue, TORTE);
    const part = await parked(venue, TORTE);
    await contribute(venue, part, "4.00");
    expect((await get("/api/transactions?type=open&status=parked")).json).toMatchObject({
      total: 1,
      rows: [{ bill: { workingOrderId: part, state: "part-paid" } }],
    });
    const invoice = await placedIssuedBill(venue, TORTE);
    const paid = await placedIssuedBill(venue, TORTE);
    expect((await collect(venue, paid, "18.00")).status).toBe(200);
    await parked(venue, TORTE);
    const url = "/api/transactions?type=open&status=to-pay";
    expect(await get(url)).toMatchObject({ status: 200, json: { total: 3 } });
    const request = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/parties/${table.partyId}/bill-request`,
      {
        requested: true,
        expectedPartyRevision: table.revision,
        submissionId: randomUUID(),
      },
    );
    expect(request.status).toBe(200);
    expect((await get(url)).json).toMatchObject({
      total: 4,
      rows: expect.arrayContaining(
        [left.tabId, table.tabId, part, invoice].map((workingOrderId) =>
          expect.objectContaining({ bill: expect.objectContaining({ workingOrderId }) }),
        ),
      ),
    });
  });

  it("narrows Open by the recorded department and zone within device access", async () => {
    const own = await parked(venue, TORTE);
    const other = await departed(venue, TORTE);
    const [counter, table] = await inTx(venue, async (tx) =>
      Promise.all(
        [own, other.tabId].map(async (id) => {
          const [order] = await tx.select().from(workingOrders).where(eq(workingOrders.id, id));
          return order!;
        }),
      ),
    );
    const url = "/api/transactions?type=open&";
    const zone = "zoneId=" + venue.counterZone;
    const department = "departmentId=" + counter!.departmentId;
    expect(await get(url + zone + "&" + department)).toMatchObject({
      status: 200,
      json: {
        total: 1,
        rows: [{ bill: { workingOrderId: own } }],
        zones: expect.arrayContaining(
          [counter!, table!].map(({ departmentId, zoneId }) =>
            expect.objectContaining({
              id: zoneId,
              departmentId,
              departmentName: expect.any(String),
              name: expect.any(String),
            }),
          ),
        ),
      },
    });
    expect(await get(url + zone + "&departmentId=" + randomUUID())).toMatchObject({
      status: 200,
      json: { total: 0 },
    });
    const outside = url + "zoneId=" + table!.zoneId;
    expect(await get(outside)).toMatchObject({ status: 200, json: { total: 1 } });
    await restrict([venue.counterZone]);
    expect(await get(outside)).toMatchObject({
      status: 200,
      json: { total: 0, zones: [{ id: venue.counterZone }] },
    });
  });

  it("filters paid bills and their payments before counting, even in Any kind", async () => {
    const id = await placedIssuedBill(venue, TORTE);
    expect((await collect(venue, id, "18.00")).status).toBe(200);
    const handover = await send(venue.app, venue.cookie, "POST", `/api/orders/${id}/collect`, {
      submissionId: randomUUID(),
    });
    expect(handover.status).toBe(200);
    const [order] = await inTx(venue, (tx) =>
      tx.select().from(workingOrders).where(eq(workingOrders.id, id)),
    );
    for (const type of ["paid", "payments", "all", "bills"]) {
      const url = `/api/transactions?type=${type}&preset=any&departmentId=${order!.departmentId}&zoneId=`;
      expect.soft(await get(url + venue.counterZone), type).toMatchObject({
        status: 200,
        json: { total: 1 },
      });
      expect.soft(await get(url + randomUUID()), type).toMatchObject({
        status: 200,
        json: { total: 0, rows: [] },
      });
    }
  });

  it("keeps a paid order in its original department when its zone moves", async () => {
    const id = await placedIssuedBill(venue, TORTE);
    expect((await collect(venue, id, "18.00")).status).toBe(200);
    const [original, current] = await inTx(venue, async (tx) => {
      const [order] = await tx.select().from(workingOrders).where(eq(workingOrders.id, id));
      const next = await createDepartment(tx, { name: "Annex", tradingName: "Annex" });
      await tx
        .update(floorZones)
        .set({ departmentId: next.id })
        .where(eq(floorZones.id, venue.counterZone));
      return [order!.departmentId, next.id];
    });
    for (const type of ["paid", "payments"]) {
      const url = `/api/transactions?type=${type}&preset=any&zoneId=${venue.counterZone}&departmentId=`;
      expect(await get(url + original)).toMatchObject({ status: 200, json: { total: 1 } });
      expect(await get(url + current)).toMatchObject({ status: 200, json: { total: 0 } });
    }
  });

  it("Open keeps old debts, narrows by staff and zone and uses only open staff options", async () => {
    const { tabId } = await departed(venue, TORTE);
    const other = await parkedBy(venue, venue.adminId, "Small beer");
    const reading = { ...venue.clock.now(), instant: new Date(Date.now() + 3 * 86_400_000) };
    const later = venue.appAt({ ...venue.clock, now: () => reading });
    const date = "preset=custom&from=2027-01-03&to=2027-01-03";
    expect(await get("/api/transactions?type=open&" + date)).toMatchObject({
      status: 200,
      json: { total: 0 },
    });
    expect(
      await send(later, venue.cookie, "GET", "/api/transactions?type=open&preset=today"),
    ).toMatchObject({
      status: 200,
      json: { total: 0 },
    });
    const own = await send(
      later,
      venue.cookie,
      "GET",
      "/api/transactions?type=open&staffId=" + venue.operatorId,
    );
    expect(own.status).toBe(200);
    const debt = { workingOrderId: tabId, collectionStatus: "left_without_paying" };
    expect(own.json).toMatchObject({ total: 1, rows: [{ bill: debt }] });
    await restrict([venue.counterZone]);
    expect(await get("/api/transactions?type=open")).toMatchObject({
      status: 200,
      json: {
        total: 1,
        rows: [{ bill: { workingOrderId: other } }],
        transactionStaff: [{ id: venue.adminId }],
      },
    });
  });
  const { giveBack, press, pressBody, tenderOf } = advanceBills(() => ({
    venue,
    offerFor: venue.offerFor,
  }));
  const openRows = async () =>
    (await get("/api/transactions?type=open")).json.rows as { bill?: unknown }[];

  it("Open follows a cash refund before handover", async () => {
    const id = await placedIssuedBill(venue, "Small beer");
    expect((await collect(venue, id, "3.00")).status).toBe(200);
    const sale = await saleOf(venue, id);
    for (const [amount, priceAfterRefunds, refunded] of [
      ["1.00", "2.00", "-1.00"],
      ["2.00", "0.00", "-3.00"],
    ] as const) {
      await giveBack(sale, amount);
      expect(await listCounterWaiting({ db: venue.db })).toMatchObject([
        { id, total: priceAfterRefunds },
      ]);
      expect((await get("/api/transactions?type=refund&preset=any")).json.rows).toContainEqual(
        expect.objectContaining({ amount: "-" + amount }),
      );
      const bill = { workingOrderId: id, total: "3.00", priceAfterRefunds, refunded };
      expect.soft(await openRows()).toMatchObject([{ bill }]);
    }
  });

  it("Open includes the tip returned with the meal after a clock correction", async () => {
    const id = await placedIssuedBill(venue, TORTE);
    await takeContribution(venue, id, "18.00", { method: "card", tip: "3.00" });
    const sale = await saleOf(venue, id);
    const body = await pressBody(sale, "4.00", await tenderOf(sale), { extra: "1.00" });
    const reading = { ...venue.clock.now(), instant: new Date(Date.now() - 600_000) };
    venue.app = venue.appAt({ ...venue.clock, now: () => reading });
    const result = await press(sale, { ...body, manualConfirmed: true });
    expect(result.status, JSON.stringify(result.json)).toBe(200);
    expect(await openRows()).toMatchObject([
      { bill: { priceAfterRefunds: "14.00", refunded: "-5.00" } },
    ]);
  });

  it("Open keeps the full price when a returned contribution was replaced before settlement", async () => {
    const id = await placedIssuedBill(venue, TORTE);
    const payment = await takeContribution(venue, id, "5.00");
    const reading = { ...venue.clock.now(), instant: new Date(Date.now() + 600_000) };
    const app = venue.appAt({ ...venue.clock, now: () => reading });
    expect((await refundAsManager({ ...venue, app }, id, payment, "5.00")).status).toBe(200);
    expect((await collect(venue, id, "18.00")).status).toBe(200);
    const rows = await openRows();
    const bill = { workingOrderId: id, total: "18.00", stillOwed: "0.00" };
    expect(rows).toMatchObject([{ bill }]);
    expect(rows[0]!.bill).not.toHaveProperty("refunded");
    await giveBack(await saleOf(venue, id), "2.00");
    expect(await openRows()).toMatchObject([{ bill: { refunded: "-2.00" } }]);
  });

  it("Open keeps an unfinished correction separate from the paid order", async () => {
    const id = await placedIssuedBill(venue, TORTE);
    expect((await collect(venue, id, "18.00")).status).toBe(200);
    const sale = await saleOf(venue, id);
    await giveBack(sale, "2.00");
    const [reason] = await inTx(venue, (tx) => listAdjustmentReasons(tx));
    const override = { personId: venue.adminId, pin: "1234" };
    const ask = {
      submissionId: randomUUID(),
      gross: "5.50",
      reasonId: reason!.id,
      note: "Overcharged",
      expectedSplit: [{ rate: "10.00", base: "5.00", tax: "0.50" }],
      override,
    };
    const correction = await openedCorrection(venue, sale, ask, venue.cookie);
    const url = `/api/invoice-corrections/${correction}/cash`;
    const cash = { submissionId: randomUUID(), amount: "3.00", override };
    const paid = await send(venue.app, venue.cookie, "POST", url, cash);
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    const rows = await openRows();
    expect(rows).toContainEqual(
      expect.objectContaining({ correction: expect.objectContaining({ left: "2.50" }) }),
    );
    const bill = rows.find((row) => row.bill)!.bill;
    expect(bill).toMatchObject({ total: "18.00", stillOwed: "0.00" });
    expect(bill).toMatchObject({ refunded: "-2.00", priceAfterRefunds: "16.00" });
  });

  it("Open leaves the other bill at a table alone after a refund", async () => {
    const party = await seatedWith(venue, "Small beer");
    const other = await placedCounterBillMovedTo(venue, venue.counterZone, party);
    await takeContribution(venue, party.tabId, "3.00");
    const before = await openRows();
    expect(before).toMatchObject([{ bill: { workingOrderId: other, total: "18.00" } }]);
    await giveBack(await saleOf(venue, party.tabId), "3.00");
    expect(await openRows()).toEqual(before);
  });

  it("Any kind finds open amounts alongside receipts and counts a paid order awaiting handover once", async () => {
    const id = await placedIssuedBill(venue, TORTE);
    expect((await collect(venue, id, "18.00")).status).toBe(200);
    const [settled] = venue.db.all<{ at: string }>(
      sql`select settled_at as at from sale_settlements ss join sales s on ss.sale_id=s.id where s.working_order_id=${id}`,
    );
    expect(await get("/api/transactions?type=open")).toMatchObject({
      json: { rows: [{ issuedAt: settled!.at }] },
    });
    const held = await parked(venue, TORTE);
    await parked(venue, "Small beer");
    const result = await get("/api/transactions?type=all&preset=any&q=18.00");
    expect(result).toMatchObject({ status: 200, json: { total: 2 } });
    for (const workingOrderId of [id, held])
      expect(result.json.rows).toContainEqual(
        expect.objectContaining({ bill: expect.objectContaining({ workingOrderId }) }),
      );
    const body = { submissionId: randomUUID() };
    const handover = await send(venue.app, venue.cookie, "POST", `/api/orders/${id}/collect`, body);
    expect(handover.status).toBe(200);
    const after = await get("/api/transactions?type=all&preset=any&q=18.00");
    expect(after.json.total).toBe(2);
    expect(after.json.rows).toContainEqual(
      expect.objectContaining({ workingOrderId: id, type: "sale" }),
    );
  });
  it("returns the venue time zone for formatting both lists", async () => {
    await inTx(venue, async (tx) =>
      tx.run(
        sql`update settings set doc = json_set(doc, '$.timeZone', ${"Pacific/Honolulu"}) where module = 'business_day'`,
      ),
    );
    expect(await get("/api/transactions?type=open")).toMatchObject({
      status: 200,
      json: { timeZone: "Pacific/Honolulu" },
    });
    expect(await get("/api/find-bill/options")).toMatchObject({
      status: 200,
      json: { timeZone: "Pacific/Honolulu" },
    });
  });
  it("returns retained edit versions for selected table and counter bills", async () => {
    const party = await seatedWith(venue, TORTE);
    await inTx(venue, (tx) =>
      tx
        .update(workingOrders)
        .set({
          editorId: null,
          editorVersion: 7,
        })
        .where(eq(workingOrders.id, party.tabId)),
    );
    const counter = await parked(venue, "Small beer");
    expect(await get(`/api/bills/${party.tabId}`)).toMatchObject({
      status: 200,
      json: {
        partyId: party.partyId,
        edit: {
          billId: party.tabId,
          editorId: null,
          editorName: null,
          editorVersion: 7,
          draftId: null,
          draftRevision: null,
        },
        close: null,
      },
    });
    await inTx(venue, (tx) =>
      tx
        .update(workingOrders)
        .set({ editorId: null, editorVersion: 11 })
        .where(eq(workingOrders.id, counter)),
    );
    expect(await get(`/api/bills/${counter}`)).toMatchObject({
      status: 200,
      json: {
        edit: {
          billId: counter,
          editorId: null,
          editorName: null,
          editorVersion: 11,
          draftId: null,
          draftRevision: null,
        },
        close: null,
      },
    });
  });
  it("lists a part-paid bill left unpaid as part-paid, with its invoice, for collection as left unpaid", async () => {
    const party = await seatedWith(venue, "Red wine bottle");
    const paid = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${party.tabId}/payments`,
      {
        submissionId: randomUUID(),
        kind: "contribution",
        amount: "5.00",
        method: "cash",
        tendered: "5.00",
        applied: "5.00",
        tip: "0.00",
      },
    );
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    const [{ revision }] = venue.db.all<{ revision: number }>(
      sql`select revision from parties where id = ${party.partyId}`,
    );
    const departed = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/parties/${party.partyId}/unpaid-departure`,
      {
        billId: party.tabId,
        expectedPartyRevision: revision,
        reason: "Se marcharon",
        override: { personId: venue.adminId, pin: "1234" },
      },
    );
    expect(departed.status, JSON.stringify(departed.json)).toBe(200);

    const listed = await get("/api/bills");
    const selected = await get(`/api/bills/${party.tabId}`);

    const expected = {
      workingOrderId: party.tabId,
      orderStatus: "placed",
      state: "part-paid",
      stillOwed: "25.00",
      collectionStatus: "left_without_paying",
      invoiceNumber: expect.stringMatching(/\/\d+$/),
    };
    expect(
      (listed.json.rows as unknown[]).find(
        (row) => (row as { workingOrderId: string }).workingOrderId === party.tabId,
      ),
    ).toMatchObject(expected);
    expect(selected).toMatchObject({ status: 200, json: expected });
  });
  it("serves authenticated pages and fresh selection", async () => {
    const id = await parked(venue, "Small beer");
    const result = await get("/api/bills");
    expect(result.status).toBe(200);
    expect(result.json).toMatchObject({
      page: 0,
      pageSize: 50,
      total: 1,
      rows: [{ workingOrderId: id }],
    });
    expect(result.json).not.toHaveProperty("openCount");
    const selected = await get(`/api/bills/${id.toUpperCase()}`);
    expect(selected.status).toBe(200);
    expect(selected.json).toMatchObject({ workingOrderId: id, total: "3.00" });
    expect(await get(`/api/bills/${randomUUID()}`)).toMatchObject({
      status: 404,
      json: { code: "working_order.not_found" },
    });
    expect(await get("/api/bills/not-an-id")).toMatchObject({
      status: 404,
      json: { code: "working_order.not_found" },
    });
    const order = await placedIssuedBill(venue, "Croquettes");
    expect((await collect(venue, order, "10.00")).status).toBe(200);
    const transactions = await get("/api/transactions?preset=any");
    expect(transactions.status).toBe(200);
    expect(transactions.json).toMatchObject({
      total: 1,
      rows: [{ workingOrderId: order, amount: "10.00" }],
      dates: null,
    });
    expect(transactions.json).not.toHaveProperty("openCount");
    expect((await get("/api/find-bill/options")).status).toBe(200);
  });

  it("requires an open session on every list, options and by-ID route", async () => {
    const id = await parked(venue, "Small beer");
    const raw = await venue.app.request("/api/bills");
    expect(raw.status).toBe(401);
    expect(await raw.json()).toEqual({ error: { code: "session.required", params: {} } });
    for (const path of [...paths, `/api/bills/${id}`]) {
      expect(await get(path, "")).toMatchObject({
        status: 401,
        json: { code: "session.required" },
      });
    }
    await inTx(venue, (tx) =>
      tx
        .update(tillSessions)
        .set({ endedAt: "2026-10-15T22:00:00.000Z" })
        .where(eq(tillSessions.deviceId, venue.deviceId)),
    );
    for (const path of [...paths, `/api/bills/${id}`])
      expect(await get(path)).toMatchObject({
        status: 401,
        json: { code: "session.required" },
      });
  });

  it("refuses a revoked device on every read", async () => {
    const id = await parked(venue, "Small beer");
    await inTx(venue, (tx) =>
      tx.update(devices).set({ active: false }).where(eq(devices.id, venue.deviceId)),
    );
    for (const path of [...paths, `/api/bills/${id}`])
      expect(await get(path)).toMatchObject({
        status: 401,
        json: { code: "device.unauthorized" },
      });
  });

  it("refuses sessions ended by a changed profile admission", async () => {
    const id = await parked(venue, "Small beer");
    const profile = await profileId();
    await inTx(venue, async (tx) => {
      await setProfileAdmission(tx, profile, { admittedStaffRoleIds: [] });
      await endSessionsNotAdmitted(tx, venue.deviceId, profile);
    });
    for (const path of [...paths, `/api/bills/${id}`])
      expect(await get(path)).toMatchObject({
        status: 401,
        json: { code: "session.required" },
      });
  });

  it("allows admitted staff reads without any ordering, payment or print capability", async () => {
    const id = await parked(venue, "Small beer");
    const profile = await profileId();
    await inTx(venue, (tx) =>
      tx.update(deviceProfiles).set({ capabilities: [] }).where(eq(deviceProfiles.id, profile)),
    );
    for (const path of [...paths, `/api/bills/${id}`]) expect((await get(path)).status).toBe(200);
  });

  it("hides out-of-scope bills, transactions and options", async () => {
    const own = await parked(venue, "Small beer");
    const foreign = await seatedWith(venue, TORTE);
    await inTx(venue, (tx) =>
      tx
        .update(workingOrderLines)
        .set({ creditedTo: venue.supervisorId })
        .where(eq(workingOrderLines.workingOrderId, foreign.tabId)),
    );
    await inTx(venue, (tx) =>
      tx.insert(sales).values({
        workingOrderId: foreign.tabId,
        source: "device",
        deviceId: venue.deviceId,
        seriesId: venue.seriesId,
        nodeId: venue.cfg.nodeId,
        invoiceNumber: 900001,
        issuedAt: "2026-10-01T12:00:00.000Z",
        issuedOffsetMinutes: 120,
        total: 1800,
        vatBreakdown: [],
        locale: venue.cfg.locale,
        invoiceLocales: [venue.cfg.locale],
        fiscalBackend: "verifactu",
        fiscalState: "not_applicable",
        counterpartyTaxId: "B12345674",
        counterpartyLegalName: "Foreign party",
        operatorId: venue.supervisorId,
      }),
    );
    const issued = await placedIssuedBill(venue, "Croquettes");
    expect((await collect(venue, issued, "10.00")).status).toBe(200);
    await restrict([venue.counterZone]);
    const ownPage = await get("/api/bills");
    expect(ownPage).toMatchObject({ status: 200, json: { total: 2 } });
    expect(
      (ownPage.json as { rows: { workingOrderId: string }[] }).rows
        .map((r) => r.workingOrderId)
        .sort(),
    ).toEqual([own, issued].sort());
    expect(await get(`/api/bills/${foreign.tabId}`)).toMatchObject({
      status: 403,
      json: { code: "service_zone.not_allowed" },
    });
    expect(await get(`/api/bills/${own}`)).toMatchObject({
      status: 200,
      json: { workingOrderId: own },
    });
    const options = await get("/api/find-bill/options");
    expect(options.status).toBe(200);
    expect((options.json as Options).transactionStaff.map((p) => p.id)).not.toContain(
      venue.supervisorId,
    );
    const transactions = await get("/api/transactions?preset=any");
    expect(transactions).toMatchObject({
      status: 200,
      json: { total: 1, rows: [{ workingOrderId: issued }] },
    });
    await restrict([]);
    expect(await get("/api/bills")).toMatchObject({
      status: 200,
      json: { rows: [], total: 0 },
    });
    expect(await get("/api/transactions?preset=any")).toMatchObject({
      status: 200,
      json: { rows: [], total: 0 },
    });
    expect(await get("/api/find-bill/options")).toMatchObject({
      status: 200,
      json: { transactionStaff: [] },
    });
  });

  it("lists only its own zones' owed bills and counter orders", async () => {
    const own = await parked(venue, "Small beer");
    const left = await departed(venue, TORTE);
    const owed = async () =>
      new Set(
        (
          (await get("/api/bills?owed=true&counter=true")).json as {
            rows: { workingOrderId: string }[];
          }
        ).rows.map((r) => r.workingOrderId),
      );
    expect(await owed()).toEqual(new Set([own, left.tabId]));
    await restrict([venue.counterZone]);
    expect(await owed()).toEqual(new Set([own]));
  });

  it("allows a legitimate bill with no recorded zone even when the permitted-zone set is empty", async () => {
    const id = await inTx(venue, async (tx) => {
      const row = await seedWorkingOrder(tx, {
        source: "operator_script",
        nodeId: venue.cfg.nodeId,
        orderNumber: 5000,
        label: "No zone",
      });
      return row!.id;
    });
    await restrict([]);
    expect(await get("/api/bills")).toMatchObject({
      status: 200,
      json: { total: 1, rows: [{ workingOrderId: id, zoneId: null }] },
    });
    expect(await get(`/api/bills/${id}`)).toMatchObject({
      status: 200,
      json: { workingOrderId: id },
    });
  });

  it("offers historical staff represented beyond the current page, and filters bills by a suspended person", async () => {
    const old = await parkedBy(venue, venue.supervisorId, "Small beer");
    await inTx(venue, (tx) =>
      tx
        .update(workingOrders)
        .set({ openedAt: "2026-10-01T00:00:00.000Z" })
        .where(eq(workingOrders.id, old)),
    );
    for (let i = 0; i < 51; i++) await parked(venue, TORTE);
    const issued = await placedIssuedBill(venue, "Croquettes");
    expect((await collect(venue, issued, "10.00")).status).toBe(200);
    await inTx(venue, (tx) =>
      tx
        .update(persons)
        .set(withFoldedPersonChanges({ status: "suspended" }))
        .where(eq(persons.id, venue.supervisorId)),
    );
    const page = await get("/api/bills");
    expect(page.status).toBe(200);
    expect(
      (page.json as { rows: { workingOrderId: string }[] }).rows.some(
        (r) => r.workingOrderId === old,
      ),
    ).toBe(false);
    const options = await get("/api/find-bill/options");
    expect(options.status).toBe(200);
    expect((options.json as Options).transactionStaff).toContainEqual({
      id: venue.operatorId,
      name: "Anna",
    });
    const filtered = await get(`/api/bills?staffId=${venue.supervisorId}`);
    expect(filtered).toMatchObject({
      status: 200,
      json: { total: 1, rows: [{ workingOrderId: old }] },
    });
    expect((await inTx(venue, (tx) => tx.select().from(sales))).length).toBe(1);
  });

  it.each([
    ["/api/bills?page=-1", "page"],
    ["/api/bills?limit=99999", "limit"],
    ["/api/bills?staffId=bad", "staffId"],
    ["/api/bills?q=x&q=y", "q"],
    ["/api/transactions?zoneId=bad", "zoneId"],
    ["/api/transactions?type=credit-note", "type"],
    ["/api/transactions?preset=custom&from=2026-10-15&to=2026-10-14", "to"],
  ])("rejects invalid list query %s", async (path, field) => {
    expect(await get(path)).toMatchObject({
      status: 400,
      json: { code: "management.request_invalid", params: { field } },
    });
  });
});

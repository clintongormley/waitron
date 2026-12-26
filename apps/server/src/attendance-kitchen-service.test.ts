import { TORTE } from "./testing/venue-dessert.js";
import { billShare } from "./testing/bill-payment-fixture.js";
import { partyRevision } from "./parties.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { observedOrderSender } from "./testing/order-writer-fixture.js";
import { setLineCourse, placeOrder } from "./testing/order-writer-fixture.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
import { eq, sql } from "drizzle-orm";
import {
  newId,
  deviceProfiles,
  devices,
  orderGroups,
  orderEvents,
  parties,
  printJobs,
  serviceCommands,
  ticketItemMoves,
  ticketItems,
  withTransaction,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";

import { attendanceDays, staffActivity } from "@waitron/workforce";
import { recordAttendanceFact, type AttendanceRecorder } from "./attendance-capture.js";
import { createCourse, createStation } from "./kitchen.js";
import { mountTillApi } from "./till-api.js";
import { bumpGroupReady } from "./order-group-readiness.js";
import { fireGroup } from "./order-group-release.js";
import { splitPartyBill } from "./testing/serve-line.js";
import { advanceTicketItem } from "./working-order-kitchen-service.js";
import { markServed } from "./working-order-serving.js";
import {
  provisionBillVenue,
  seatedHeldWith,
  seatedWith,
  send as rawSend,
  type BillVenue,
} from "./testing/bill-venue.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});
let v: BillVenue, courseId: string, stationId: string, destination: string;
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-01-05T09:00:00Z"));
  v = await provisionBillVenue(suite.db);
  const [device] = await suite.db.select().from(devices).where(eq(devices.id, v.deviceId));
  const [profile] = await suite.db
    .select()
    .from(deviceProfiles)
    .where(eq(deviceProfiles.id, device!.deviceProfileId));
  await suite.db
    .update(deviceProfiles)
    .set({ capabilities: [...(profile!.capabilities as string[]), "run-the-pass"] })
    .where(eq(deviceProfiles.id, profile!.id));
  await withTransaction(suite.db, async (tx) => {
    stationId = (await createStation(tx, { name: "Kitchen", isDefault: true })).id;
    destination = (await createStation(tx, { name: "Bar" })).id;
    courseId = (await createCourse(tx, { name: "Main", displayOrder: 0 })).id;
  });
  const reading = v.clock.now();
  vi.spyOn(v.clock, "now").mockReturnValue({
    ...reading,
    instant: new Date("2026-01-05T16:40:00.987Z"),
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});
const actions = [
  "ticket-preparing",
  "ticket-ready",
  "group-fire",
  "bill-ready",
  "group-ready",
  "served",
  "unserved",
  "group-served",
  "station-move",
  "hand-over",
] as const;
type Action = (typeof actions)[number];
function api(attendance?: AttendanceRecorder) {
  const app = new Hono();
  mountTillApi(
    app,
    {
      admission: testTradingAdmission(),
      db: suite.db,
      cfg: v.cfg,
      backend: v.backend,
      clock: v.clock,
      secureCookies: false,
      venueLocale: "es",
      attendance,
    },
    () => {},
  );
  return app;
}
async function prepare(action: Action) {
  const party = await seatedHeldWith(v, "House salad");
  const [line] = await suite.db
    .select()
    .from(workingOrderLines)
    .where(eq(workingOrderLines.workingOrderId, party.tabId));
  await withTransaction(suite.db, async (tx) => {
    await setLineCourse(tx, party.tabId, 1, courseId);
    if (action === "group-fire")
      await tx
        .update(orderGroups)
        .set({ state: "held", firedAt: null })
        .where(eq(orderGroups.id, line!.groupId!));
    if (action !== "group-fire")
      await fireGroup(tx, v.cfg, party.partyId, line!.groupId!, {
        submissionId: newId(),
        expectedPartyRevision: await partyRevision(tx, party.partyId),
        operatorId: v.operatorId,
      });
    if (action === "bill-ready")
      await tx
        .update(workingOrderLines)
        .set({ groupId: null })
        .where(eq(workingOrderLines.id, line!.id));
    if (action === "unserved")
      await markServed(tx, v.cfg, party.partyId, [{ lineId: line!.id, quantity: "1" }], {
        submissionId: newId(),
        expectedPartyRevision: await partyRevision(tx, party.partyId),
        operatorId: v.adminId,
      });
  });
  const [ticket] = await suite.db
    .select()
    .from(ticketItems)
    .where(eq(ticketItems.workingOrderLineId, line!.id));
  if (action === "ticket-ready")
    await withTransaction(suite.db, (tx) => advanceTicketItem(tx, ticket!.id, "preparing"));
  if (action === "hand-over") {
    await placeOrder(
      { admission: testTradingAdmission(), db: suite.db, backend: v.backend, clock: v.clock },
      v.cfg,
      party.tabId,
      v.adminId,
    );
    expect(
      await send(
        v.app,
        v.cookie,
        "POST",
        `/api/working-orders/${party.tabId}/payments`,
        billShare("cash", "12.00"),
      ),
    ).toMatchObject({ status: 200 });
  }
  const [current] = await suite.db.select().from(parties).where(eq(parties.id, party.partyId));
  return {
    ...party,
    revision: current!.revision,
    lineId: line!.id,
    groupId: line!.groupId!,
    ticketId: ticket!.id,
    submissionId: newId(),
  };
}
function command(app: Hono, action: Action, order: Awaited<ReturnType<typeof prepare>>) {
  let path: string, body: Record<string, unknown>;
  if (action === "hand-over") {
    path = `/api/orders/${order.tabId}/collect`;
    body = { submissionId: order.submissionId };
  } else if (action.startsWith("ticket-")) {
    path = `/api/ticket-items/${order.ticketId}/advance`;
    body = { stationId, to: action.slice(7) };
  } else if (action === "bill-ready") {
    path = `/api/orders/${order.tabId}/ready`;
    body = {};
  } else if (action === "station-move") {
    path = `/api/working-orders/${order.tabId}/lines/move-station`;
    body = { submissionId: order.submissionId, lineIds: [order.lineId], stationId: destination };
  } else {
    path = `/api/parties/${order.partyId}/${action.startsWith("group-") ? `groups/${order.groupId}/${action.slice(6)}` : action}`;
    body = {
      submissionId: order.submissionId,
      expectedPartyRevision: order.revision,
      items: [{ lineId: order.lineId, quantity: "1" }],
    };
  }
  return send(app, v.cookie, "POST", path, {
    ...body,
    personId: v.adminId,
    operatorId: v.adminId,
    at: "2026-01-06T22:00:00Z",
  });
}
async function state() {
  return {
    orders: await suite.db.select().from(workingOrders),
    lines: await suite.db.select().from(workingOrderLines),
    tickets: await suite.db.select().from(ticketItems),
    prints: await suite.db.select().from(printJobs),
    commands: await suite.db.select().from(serviceCommands),
    parties: await suite.db.select().from(parties),
    groups: await suite.db
      .select()
      .from(orderEvents)
      .where(sql`${orderEvents.kind} like 'group.%'`),
    orderGroups: await suite.db.select().from(orderGroups),
    moves: await suite.db.select().from(ticketItemMoves),
    facts: await suite.db.select().from(staffActivity),
    days: await suite.db.select().from(attendanceDays),
  };
}
describe("kitchen service attendance", () => {
  it("group preparation captures each affected bill once at one trusted instant", async () => {
    const party = await seatedWith(v, "House salad", TORTE);
    const [line] = await suite.db
      .select()
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, party.tabId));
    await withTransaction(suite.db, (tx) =>
      splitPartyBill(tx, v.cfg, party.tabId, [{ lineNo: 2 }]),
    );
    const [current] = await suite.db.select().from(parties).where(eq(parties.id, party.partyId));
    const reading = v.clock.now();
    vi.spyOn(v.clock, "now")
      .mockReturnValueOnce(reading)
      .mockImplementation(() => {
        throw new Error("second command clock read");
      });
    await withTransaction(suite.db, (tx) =>
      bumpGroupReady(
        tx,
        party.partyId,
        line!.groupId!,
        {
          submissionId: newId(),
          expectedPartyRevision: current!.revision,
          operatorId: v.operatorId,
        },
        { personId: v.operatorId },
        { recorder: recordAttendanceFact, clock: v.clock },
      ),
    );
    const facts = (await state()).facts;
    expect(facts.map((row) => [row.personId, row.lastAt])).toEqual([
      [v.operatorId, "2026-01-05T16:40:00.000Z"],
    ]);
  });
  it.each(["served", "group-served"] as const)(
    "%s accepts a view behind only by Ready, but refuses another waiter serving it again",
    async (action) => {
      const order = await prepare("group-ready");
      const app = api(recordAttendanceFact);
      expect(await command(app, "group-ready", order)).toMatchObject({ status: 200 });
      const serve = { ...order, submissionId: newId() };
      const answer = await command(app, action, serve);
      expect(answer).toMatchObject({ status: 200, json: { revision: order.revision + 2 } });
      expect((await state()).lines.find((line) => line.id === order.lineId)?.servedQuantity).toBe(
        1000,
      );
      expect(await command(app, action, serve)).toEqual(answer);
      expect(await command(app, action, { ...order, submissionId: newId() })).toMatchObject({
        status: 409,
        json: { code: "party.out_of_date" },
      });
    },
  );

  it.each(["served", "group-served"] as const)(
    "refuses %s from a revision ahead of the table",
    async (action) => {
      const order = await prepare(action);
      const ahead = { ...order, revision: order.revision + 1 };
      expect(await command(api(), action, ahead)).toMatchObject({
        status: 409,
        json: { code: "party.out_of_date" },
      });
    },
  );

  it("Undo Serve still needs the current revision after Ready", async () => {
    const order = await prepare("unserved");
    const app = api();
    expect(await command(app, "group-ready", order)).toMatchObject({ status: 200 });
    expect(await command(app, "unserved", { ...order, submissionId: newId() })).toMatchObject({
      status: 409,
      json: { code: "party.out_of_date" },
    });
  });

  it("another table's Ready cannot hide a Serve at the same revision", async () => {
    const app = api();
    const order = await prepare("served");
    const other = await prepare("group-ready");
    expect(await command(app, "group-ready", other)).toMatchObject({
      status: 200,
      json: { revision: order.revision + 1 },
    });
    expect(await command(app, "served", order)).toMatchObject({ status: 200 });
    expect(await command(app, "served", { ...order, submissionId: newId() })).toMatchObject({
      status: 409,
      json: { code: "party.out_of_date" },
    });
  });

  it("a later Ready cannot hide an intervening Undo from Serve", async () => {
    const order = await prepare("group-ready");
    const app = api(recordAttendanceFact);
    expect(await command(app, "group-ready", order)).toMatchObject({ status: 200 });
    const url = `/api/parties/${order.partyId}/groups/${order.groupId}/ready`;
    const undo = {
      submissionId: newId(),
      undoOf: order.submissionId,
      expectedPartyRevision: order.revision + 1,
    };
    expect(await send(app, v.cookie, "POST", url, undo)).toMatchObject({ status: 200 });
    const again = { ...order, revision: order.revision + 2, submissionId: newId() };
    expect(await command(app, "group-ready", again)).toMatchObject({ status: 200 });
    expect(await command(app, "served", { ...order, submissionId: newId() })).toMatchObject({
      status: 409,
      json: { code: "party.out_of_date" },
    });
  });

  it("counts a signed-in pass reversal once even when replayed", async () => {
    const order = await prepare("group-ready");
    const recorder = vi.fn(recordAttendanceFact);
    const app = api(recorder);
    expect(await command(app, "group-ready", order)).toMatchObject({ status: 200 });
    const body = {
      submissionId: newId(),
      undoOf: order.submissionId,
      expectedPartyRevision: order.revision + 1,
    };
    const url = `/api/parties/${order.partyId}/groups/${order.groupId}/ready`;
    for (let i = 0; i < 2; i++)
      expect(await send(app, v.cookie, "POST", url, body)).toMatchObject({ status: 200 });
    expect(recorder).toHaveBeenCalledTimes(2);
    expect(recorder.mock.calls[1]![1].personId).toBe(v.operatorId);
  });

  it.each(actions)("%s captures the admitted human activity with its command", async (action) => {
    const order = await prepare(action);
    expect(await command(api(recordAttendanceFact), action, order)).toMatchObject({ status: 200 });
    const after = await state();
    expect(after.facts.map((row) => [row.personId, row.lastAt])).toEqual([
      [v.operatorId, "2026-01-05T16:40:00.000Z"],
    ]);
    expect(after.days.map((r) => [r.businessDay, r.dirtyRevision])).toEqual([["2026-01-05", 1]]);
    const ticket = after.tickets.find((r) => r.id === order.ticketId)!;
    const line = after.lines.find((r) => r.id === order.lineId)!;
    if (action === "hand-over")
      expect(after.orders.find((r) => r.id === order.tabId)!.collectedAt).not.toBeNull();
    if (action.endsWith("-preparing")) expect(ticket.state).toBe("preparing");
    if (action.endsWith("-ready")) expect(ticket.state).toBe("ready");
    if (action === "group-fire") expect(ticket.firedAt).not.toBeNull();
    if (action === "station-move") expect(ticket.stationId).toBe(destination);
    if (action === "served" || action === "group-served" || action === "unserved")
      expect(line.servedQuantity).toBe(action === "unserved" ? 0 : 1000);
  });
});

const send = observedOrderSender(() => suite.db, rawSend);

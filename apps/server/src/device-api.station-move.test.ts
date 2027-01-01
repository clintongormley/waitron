import { TORTE } from "./testing/venue-dessert.js";
import { addFixtureExtra } from "./testing/portion-bill.js";
import { ticketItemsWithBill } from "./testing/ticket-items-with-bill.js";
import { seedDeviceProfiles, seedActivityActor } from "@waitron/db/testing/seed.js";
import { randomUUID } from "node:crypto";
import { PERSON_HEADER } from "@waitron/shared";
import type { Hono } from "hono";
import { eq, inArray } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  kitchenStations,
  devices,
  ticketItemMoves,
  ticketItems,
  workingOrderLines,
  workingOrders,
  printJobs,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import type { DeviceKitchenScreen } from "@waitron/module";
import { listStationNotices, setStationToday } from "@waitron/venue-service";
import { mountDeviceApi } from "./device-api.js";
import { DEVICE_COOKIE } from "./device-session.js";
import { SESSION_COOKIE } from "./till-session.js";
import { loginWithPin } from "@waitron/identity";
import { createPairingMode } from "./pairing-mode.js";
import { enrolDeviceForTest } from "./testing/enrol.js";
import { createStation } from "./kitchen.js";
import { moveDishesToStation } from "./station-move.js";
import { readBillEditState } from "./bill-editing.js";
import { saveDraft } from "./order-drafts.js";
import {
  inTx,
  provisionBillVenue,
  seatedWith,
  send,
  type BillVenue,
} from "./testing/bill-venue.js";

let venue: BillVenue;
let app: Hono;
let bar: string;
let grill: string;
let off: string;
useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
    await inTx(venue, async (tx) => {
      bar = (await createStation(tx, { name: "Bar", isDefault: true })).id;
      grill = (await createStation(tx, { name: "Grill" })).id;
      off = (await createStation(tx, { name: "Fryer" })).id;
      await tx.update(kitchenStations).set({ active: false }).where(eq(kitchenStations.id, off));
    });
    app = venue.app;
    mountDeviceApi(
      app,
      { db, cfg: venue.cfg, secureCookies: false, pairingMode: createPairingMode() },
      () => {},
    );
  },
});

/** A device of `formFactor` running `screen`, whose profile lists `capabilities`. */
async function display(
  screen: DeviceKitchenScreen,
  capabilities: readonly string[] = ["take-orders", "prepare-orders"],
  formFactor: "kds" | "pos" = "kds",
): Promise<{ id: string; cookie: string }> {
  const [profile] = await seedDeviceProfiles(venue.db, {
    name: `Display ${randomUUID()}`,
    formFactor,
    capabilities: [...capabilities],
  });
  const joined = await enrolDeviceForTest(venue.db, venue.cfg, {
    name: `Display ${randomUUID()}`,
    profileId: profile!.id,
    kitchenScreen: screen,
  });
  return { id: joined.deviceId, cookie: `${DEVICE_COOKIE}=${joined.deviceId}.${joined.token}` };
}

/** A till running a station screen at Bar, with the operator signed in on it. */
async function tillAtBar(): Promise<string> {
  const till = await display(stationScreen(bar), ["take-orders", "prepare-orders"], "pos");
  const session = await inTx(venue, (tx) =>
    loginWithPin(tx, { deviceId: till.id, personId: venue.operatorId, pin: "5555" }),
  );
  return `${SESSION_COOKIE}=${session.token}; ${till.cookie}`;
}

const stationScreen = (...stationIds: string[]): DeviceKitchenScreen => ({
  kind: "station",
  stationIds,
  zoneIds: null,
});
const passScreen: DeviceKitchenScreen = { kind: "pass", stationIds: null, zoneIds: null };

async function sentDish() {
  const { tabId } = await seatedWith(venue, "Seafood rice");
  const [item] = await inTx(venue, (tx) =>
    ticketItemsWithBill(tx).where(eq(workingOrderLines.workingOrderId, tabId)),
  );
  return { tabId, item: item! };
}

const movesOf = (lineId: string) =>
  inTx(venue, (tx) =>
    tx.select().from(ticketItemMoves).where(eq(ticketItemMoves.workingOrderLineId, lineId)),
  );

const move = (
  cookie: string,
  tabId: string,
  body: { submissionId?: string; lineIds?: unknown; stationId?: unknown },
) =>
  send(app, cookie, "POST", `/api/device/working-orders/${tabId}/lines/move-station`, {
    submissionId: randomUUID(),
    ...body,
  });

describe("POST /api/device/working-orders/:id/lines/move-station", () => {
  it("keeps kitchen authority when another person edits this bill", async () => {
    const screen = await display(stationScreen(bar));
    const { tabId, item } = await sentDish();
    const saved = await inTx(venue, async (tx) => {
      const [bill] = await tx.select().from(workingOrders).where(eq(workingOrders.id, tabId));
      const expectedEdit = await readBillEditState(tx, tabId);
      return saveDraft(tx, bill!.partyId!, venue.adminId, {
        billId: tabId,
        draftId: null,
        revision: 0,
        expectedEdit,
        lines: [{ menuItemId: venue.offerFor(TORTE), quantity: "1" }],
      });
    });
    const answer = await send(
      app,
      screen.cookie,
      "POST",
      `/api/device/working-orders/${tabId}/lines/move-station`,
      {
        submissionId: randomUUID(),
        lineIds: [item.workingOrderLineId],
        stationId: grill,
        kind: "order",
        expectedEdit: null,
        personId: venue.operatorId,
      },
    );
    expect(answer.status).toBe(200);
    expect(await movesOf(item.workingOrderLineId)).toEqual([
      expect.objectContaining({
        movedByDeviceId: screen.id,
        movedByPersonId: null,
        fromStationId: bar,
        toStationId: grill,
      }),
    ]);
    expect(await inTx(venue, (tx) => readBillEditState(tx, tabId))).toEqual(saved.edit);
  });
  it.each([false, true])(
    "refuses an extra without changing the request's dishes (mixed: %s)",
    async (mixed) => {
      const screen = await display(stationScreen(bar));
      const { tabId } = await seatedWith(venue, "Seafood rice");
      const [dish] = await inTx(venue, (tx) =>
        ticketItemsWithBill(tx).where(eq(workingOrderLines.workingOrderId, tabId)),
      );
      const extraId = await inTx(venue, (tx) =>
        addFixtureExtra(
          tx,
          venue.cfg,
          tabId,
          dish!.workingOrderLineId,
          venue.offerFor("Small beer"),
          true,
        ),
      );
      const snapshot = () =>
        inTx(venue, async (tx) => ({
          items: await ticketItemsWithBill(tx).where(eq(workingOrderLines.workingOrderId, tabId)),
          lines: await tx
            .select()
            .from(workingOrderLines)
            .where(eq(workingOrderLines.workingOrderId, tabId)),
          order: await tx.select().from(workingOrders).where(eq(workingOrders.id, tabId)),
          moves: await tx.select().from(ticketItemMoves),
          jobs: await tx.select().from(printJobs),
        }));
      const before = await snapshot();
      const answer = await move(screen.cookie, tabId, {
        submissionId: randomUUID(),
        lineIds: mixed ? [dish!.workingOrderLineId, extraId] : [extraId],
        stationId: grill,
        ...{ includeExtras: true },
      });
      expect({ status: answer.status, ...answer.json }).toMatchObject({
        status: 400,
        code: "ticket.extra_not_movable",
        params: { workingOrderId: tabId, lineId: extraId },
      });
      expect(await snapshot()).toEqual(before);
    },
  );

  it("moves a queued dish at the screen's station to another active station", async () => {
    const screen = await display(stationScreen(bar));
    const { tabId, item } = await sentDish();
    const answer = await move(screen.cookie, tabId, {
      lineIds: [item.workingOrderLineId],
      stationId: grill,
    });
    expect(answer.status).toBe(200);
    expect(answer.json).toMatchObject({
      stationId: grill,
      moved: [{ workingOrderLineId: item.workingOrderLineId, fromStationId: bar }],
    });
    expect(await movesOf(item.workingOrderLineId)).toEqual([
      expect.objectContaining({
        fromStationId: bar,
        toStationId: grill,
        movedByDeviceId: screen.id,
        movedByPersonId: null,
      }),
    ]);
    const notices = await inTx(venue, (tx) => listStationNotices(tx, bar));
    expect(notices.at(-1)).toMatchObject({
      kind: "rerouted",
      reroutedTo: "Grill",
      workingOrderId: tabId,
    });
  });

  it.each(["no session", "a leftover session", "a person header alone"] as const)(
    "records a kitchen screen's move against the device alone (%s)",
    async (session) => {
      const source = await display(stationScreen(bar));
      const receiving = await display(stationScreen(grill));
      const { tabId, item } = await sentDish();
      const login = await app.request("/api/session", {
        method: "POST",
        headers: { cookie: source.cookie, "content-type": "application/json" },
        body: JSON.stringify({ personId: venue.operatorId, pin: "5555" }),
      });
      expect(login.status).toBe(403);
      expect(((await login.json()) as { error: unknown }).error).toMatchObject({
        code: "device.forbidden_action",
        params: { action: "sign_in" },
      });
      let cookie = source.cookie;
      if (session === "a leftover session") {
        const leftover = await inTx(venue, (tx) =>
          loginWithPin(tx, { deviceId: source.id, personId: venue.operatorId, pin: "5555" }),
        );
        cookie = `${SESSION_COOKIE}=${leftover.token}; ${cookie}`;
      }
      const answer = await send(
        app,
        cookie,
        "POST",
        `/api/device/working-orders/${tabId}/lines/move-station`,
        { submissionId: randomUUID(), lineIds: [item.workingOrderLineId], stationId: grill },
        session === "no session" ? {} : { [PERSON_HEADER]: venue.operatorId },
      );
      expect(answer.status).toBe(200);
      expect(answer.json).toEqual({
        revision: expect.any(Number),
        stationId: grill,
        moved: [{ workingOrderLineId: item.workingOrderLineId, fromStationId: bar }],
      });
      const label = `${session} display`;
      await inTx(venue, (tx) => tx.update(devices).set({ label }).where(eq(devices.id, source.id)));
      const [record] = await movesOf(item.workingOrderLineId);
      expect(record).toMatchObject({ movedByDeviceId: source.id, movedByPersonId: null });
      const screen = await send(app, receiving.cookie, "GET", "/api/device/station-screen");
      expect(screen.status).toBe(200);
      const station = (
        screen.json.stations as { id: string; queue: { orderId: string; items: unknown[] }[] }[]
      ).find((row) => row.id === grill)!;
      expect(station.queue.find((row) => row.orderId === tabId)!.items[0]).toHaveProperty(
        "lastMove",
        { fromStationName: "Bar", personName: null, deviceName: label, movedAt: record!.movedAt },
      );
    },
  );

  it("refuses a dish at a station the screen does not work, and moves nothing", async () => {
    const screen = await display(stationScreen(grill));
    const { tabId, item } = await sentDish();
    const answer = await move(screen.cookie, tabId, {
      lineIds: [item.workingOrderLineId],
      stationId: grill,
    });
    expect(answer.status).toBe(403);
    expect(answer.json).toMatchObject({
      code: "device.forbidden_station",
      params: { stationId: bar },
    });
    const [after] = await inTx(venue, (tx) =>
      tx.select().from(ticketItems).where(eq(ticketItems.id, item.id)),
    );
    expect(after!.stationId).toBe(bar);
    expect(await movesOf(item.workingOrderLineId)).toEqual([]);
  });

  it("refuses a display whose profile does not take orders", async () => {
    const screen = await display(stationScreen(bar), ["prepare-orders"]);
    const { tabId, item } = await sentDish();
    const answer = await move(screen.cookie, tabId, {
      lineIds: [item.workingOrderLineId],
      stationId: grill,
    });
    expect(answer.status).toBe(403);
    expect(answer.json).toMatchObject({
      code: "device.forbidden_action",
      params: { action: "take-orders" },
    });
  });

  it("refuses a till with a session and a station screen, and a display with only a pass screen", async () => {
    const { tabId, item } = await sentDish();
    const pass = await display(passScreen);
    for (const cookie of [await tillAtBar(), pass.cookie]) {
      const answer = await move(cookie, tabId, {
        lineIds: [item.workingOrderLineId],
        stationId: grill,
      });
      expect({ status: answer.status, code: answer.json.code }).toEqual({
        status: 401,
        code: "device.unauthorized",
      });
    }
    expect(await movesOf(item.workingOrderLineId)).toEqual([]);
  });

  it("refuses a dish already at the destination when the screen does not work there, and moves nothing", async () => {
    const screen = await display(stationScreen(bar));
    const { tabId } = await seatedWith(venue, "Seafood rice", "Small beer");
    const items = await inTx(venue, (tx) =>
      ticketItemsWithBill(tx).where(eq(workingOrderLines.workingOrderId, tabId)),
    );
    expect(items).toHaveLength(2);
    const [atBar, atGrill] = items as [(typeof items)[0], (typeof items)[0]];
    await inTx(venue, (tx) =>
      moveDishesToStation(
        tx,
        venue.cfg,
        tabId,
        { submissionId: randomUUID(), lineIds: [atGrill.workingOrderLineId], stationId: grill },
        { deviceId: screen.id, personId: null, kind: "kitchen" },
      ),
    );
    const answer = await move(screen.cookie, tabId, {
      lineIds: [atBar.workingOrderLineId, atGrill.workingOrderLineId],
      stationId: grill,
    });
    expect(answer.status).toBe(403);
    expect(answer.json).toMatchObject({
      code: "device.forbidden_station",
      params: { stationId: grill },
    });
    const [after] = await inTx(venue, (tx) =>
      tx.select().from(ticketItems).where(eq(ticketItems.id, atBar.id)),
    );
    expect(after!.stationId).toBe(bar);
    expect(await movesOf(atBar.workingOrderLineId)).toEqual([]);
  });

  it("refuses a dish from another order beside one of its own, and moves nothing", async () => {
    const screen = await display(stationScreen(bar));
    const own = await sentDish();
    const other = await sentDish();
    const answer = await move(screen.cookie, own.tabId, {
      lineIds: [own.item.workingOrderLineId, other.item.workingOrderLineId],
      stationId: grill,
    });
    expect(answer.status).toBe(400);
    expect(answer.json).toMatchObject({ code: "tab.line_not_found" });
    const after = await inTx(venue, (tx) =>
      tx
        .select()
        .from(ticketItems)
        .where(inArray(ticketItems.id, [own.item.id, other.item.id])),
    );
    expect(after.map((row) => row.stationId)).toEqual([bar, bar]);
    expect(await movesOf(own.item.workingOrderLineId)).toEqual([]);
    expect(await movesOf(other.item.workingOrderLineId)).toEqual([]);
  });

  it("answers a started dish and a deleted destination as the till does", async () => {
    const screen = await display(stationScreen(bar));
    const { tabId, item } = await sentDish();
    const inactive = await move(screen.cookie, tabId, {
      lineIds: [item.workingOrderLineId],
      stationId: off,
    });
    expect(inactive.status).toBe(400);
    expect(inactive.json).toMatchObject({ code: "station.not_found", params: { stationId: off } });
    await inTx(venue, (tx) =>
      tx.update(ticketItems).set({ state: "preparing" }).where(eq(ticketItems.id, item.id)),
    );
    const started = await move(screen.cookie, tabId, {
      lineIds: [item.workingOrderLineId],
      stationId: grill,
    });
    expect(started.status).toBe(409);
    expect(started.json).toMatchObject({ code: "ticket.already_started" });
  });

  it("leaves the source name out of a started refusal to a display at another station", async () => {
    const screen = await display(stationScreen(grill));
    const { tabId, item } = await sentDish();
    await inTx(venue, (tx) =>
      tx.update(ticketItems).set({ state: "preparing" }).where(eq(ticketItems.id, item.id)),
    );

    const answer = await move(screen.cookie, tabId, {
      lineIds: [item.workingOrderLineId],
      stationId: grill,
    });

    expect(answer.status).toBe(409);
    expect(answer.json.code).toBe("ticket.already_started");
    expect(answer.json.params).toEqual({ ticketItemId: item.id });
  });

  it("validates its order id and body as the till's route does", async () => {
    const screen = await display(stationScreen(bar));
    const { tabId, item } = await sentDish();
    const lineId = item.workingOrderLineId;
    const badOrder = await move(screen.cookie, "not-a-uuid", {
      lineIds: [lineId],
      stationId: grill,
    });
    expect(badOrder.status).toBe(404);
    expect(badOrder.json).toMatchObject({ code: "working_order.not_found" });
    const noLines = await move(screen.cookie, tabId, { lineIds: [], stationId: grill });
    expect(noLines.status).toBe(400);
    expect(noLines.json).toMatchObject({
      code: "management.request_invalid",
      params: { field: "lineIds" },
    });
    const badLine = await move(screen.cookie, tabId, { lineIds: ["bad"], stationId: grill });
    expect(badLine.status).toBe(400);
    expect(badLine.json).toMatchObject({ code: "tab.line_not_found" });
    const badStation = await move(screen.cookie, tabId, { lineIds: [lineId], stationId: "bad" });
    expect(badStation.status).toBe(400);
    expect(badStation.json).toMatchObject({ code: "station.not_found" });
    const noSubmission = await send(
      app,
      screen.cookie,
      "POST",
      `/api/device/working-orders/${tabId}/lines/move-station`,
      { lineIds: [lineId], stationId: grill },
    );
    expect(noSubmission.status).toBe(400);
  });

  it("answers 404 for an unknown order in the address, and 400 when only the body misses", async () => {
    const screen = await display(stationScreen(bar));
    const { tabId } = await sentDish();
    const unknownOrder = randomUUID();
    const body = { lineIds: [randomUUID()], stationId: grill };
    const missedAddress = await move(screen.cookie, unknownOrder, body);
    expect(missedAddress.status).toBe(404);
    expect(missedAddress.json).toMatchObject({
      code: "working_order.not_found",
      params: { workingOrderId: unknownOrder },
    });
    const missedBody = await move(screen.cookie, tabId, body);
    expect(missedBody.status).toBe(400);
    expect(missedBody.json).toMatchObject({ code: "tab.line_not_found" });
  });

  it("replays a retried submission without a second move", async () => {
    const screen = await display(stationScreen(bar, grill));
    const { tabId, item } = await sentDish();
    const request = { submissionId: randomUUID(), lineIds: [item.workingOrderLineId] };
    const first = await move(screen.cookie, tabId, { ...request, stationId: grill });
    const again = await move(screen.cookie, tabId, { ...request, stationId: grill });
    expect(first.status).toBe(200);
    expect(again).toEqual(first);
    expect(await movesOf(item.workingOrderLineId)).toHaveLength(1);
  });

  it("replays the first answer even once the dish sits at a station the screen does not work", async () => {
    const screen = await display(stationScreen(bar));
    const { tabId, item } = await sentDish();
    const request = {
      submissionId: randomUUID(),
      lineIds: [item.workingOrderLineId],
      stationId: grill,
    };
    const first = await move(screen.cookie, tabId, request);
    expect(first.status).toBe(200);
    const retry = await move(screen.cookie, tabId, request);
    expect(retry).toEqual(first);
    expect(await movesOf(item.workingOrderLineId)).toHaveLength(1);
  });
});

describe("GET /api/device/stations", () => {
  it("lists every active station with whether it is open today", async () => {
    const screen = await display(stationScreen(bar));
    await inTx(venue, async (tx) =>
      setStationToday(tx, grill, { to: null }, new Date(), await seedActivityActor(tx)),
    );
    try {
      const answer = await send(app, screen.cookie, "GET", "/api/device/stations");
      expect(answer.status).toBe(200);
      const listed = answer.json as unknown as { id: string; open: boolean }[];
      expect(listed).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id: bar, name: "Bar", open: true }),
          expect.objectContaining({ id: grill, name: "Grill", open: false }),
        ]),
      );
      expect(listed.map((station) => station.id)).not.toContain(off);
    } finally {
      await inTx(venue, async (tx) =>
        setStationToday(tx, grill, null, new Date(), await seedActivityActor(tx)),
      );
    }
  });

  it("refuses a till with a station screen and a display with only a pass screen", async () => {
    const pass = await display(passScreen);
    for (const cookie of [await tillAtBar(), pass.cookie]) {
      const answer = await send(app, cookie, "GET", "/api/device/stations");
      expect({ status: answer.status, code: answer.json.code }).toEqual({
        status: 401,
        code: "device.unauthorized",
      });
    }
  });
});

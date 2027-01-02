import { liveResourceTypesForModules } from "./live-resources.js";
import { Hono } from "hono";
import { eq } from "drizzle-orm";
import { expect, it, vi } from "vitest";
import {
  CORE_MIGRATIONS,
  CORE_CHANGE_SOURCES,
  installChangeFeed,
  diningTables,
  floorZones,
  withTransaction,
  subscribeToChanges,
  devices,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedDevice, seedTaxpayer, seedVenue, seedZone } from "@waitron/db/testing/seed.js";
import { hashDeviceToken } from "@waitron/identity";
import { LiveEvents, changeSubscriber } from "./live-api.js";
import { recordSighting } from "./device-session.js";
import { mountDeviceLiveApi } from "./device-live-api.js";
import { deviceCookieForTest } from "./testing/enrol.js";
import { createHandoverGate } from "./handover-gate.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });
const path = '/api/live/events?resources=[{"type":"printers"}]';
async function fixture(resourceTypes: readonly string[] = ["printers"]) {
  await seedTaxpayer(suite.db);
  await seedVenue(suite.db);
  const { deviceId } = await seedDevice(suite.db);
  const cookie = await deviceCookieForTest(suite.db, deviceId);
  const bus = new LiveEvents();
  const gate = createHandoverGate();
  const app = new Hono();
  app.use("*", gate.middleware);
  mountDeviceLiveApi(app, { db: suite.db, bus, resourceTypes }, () => {});
  return { app, bus, gate, deviceId, cookie };
}

it("an enrolled device without a person hears types only and does not hold up stepdown", async () => {
  const { app, bus, gate, cookie } = await fixture();
  const response = await app.request(path, { headers: { cookie } });
  expect(response.status).toBe(200);
  const reader = response.body!.getReader();
  try {
    expect(new TextDecoder().decode((await reader.read()).value)).toBe(
      "event: ready\ndata: {}\n\n",
    );
    gate.close({ allowed: () => false });
    expect(await gate.settled(50)).toEqual({ remaining: [] });
    expect(bus.subscriberCount).toBe(1);
    bus.publish({ resources: [{ type: "printers", id: "secret" }] });
    expect(new TextDecoder().decode((await reader.read()).value)).toBe(
      'event: change\ndata: [{"type":"printers"}]\n\n',
    );
  } finally {
    await reader.cancel();
  }
});

it("refuses missing device proof", async () => {
  const { app, bus } = await fixture();
  const response = await app.request(path);
  expect(response.status).toBe(401);
  expect(await response.json()).toMatchObject({ error: { code: "device.unauthorized" } });
  expect(bus.subscriberCount).toBe(0);
});

it("a device interest naming one id still hears another id of that type", async () => {
  const { app, bus, cookie } = await fixture();
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  const response = await app.request(
    '/api/live/events?resources=[{"type":"printers","id":"known"}]',
    {
      headers: { cookie },
    },
  );
  const reader = response.body!.getReader();
  try {
    await reader.read();
    bus.publish({ resources: [{ type: "printers", id: "another" }] });
    await vi.advanceTimersByTimeAsync(15_000);
    expect(new TextDecoder().decode((await reader.read()).value)).toBe(
      'event: change\ndata: [{"type":"printers"}]\n\n',
    );
  } finally {
    await reader.cancel();
    vi.useRealTimers();
  }
});

it("refuses an unknown interest type", async () => {
  const { app, cookie } = await fixture();
  const response = await app.request('/api/live/events?resources=[{"type":"unknown"}]', {
    headers: { cookie },
  });
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({ error: { code: "management.request_invalid" } });
});

it.each(["revoked", "token replaced"])(
  "invalidates a device at the next heartbeat when %s",
  async (change) => {
    const { app, bus, cookie, deviceId } = await fixture();
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const response = await app.request(path, { headers: { cookie } });
    const reader = response.body!.getReader();
    try {
      await reader.read();
      await suite.db
        .update(devices)
        .set(
          change === "revoked" ? { active: false } : { tokenHash: hashDeviceToken("replacement") },
        )
        .where(eq(devices.id, deviceId));
      await vi.advanceTimersByTimeAsync(15_000);
      expect(new TextDecoder().decode((await reader.read()).value)).toBe(
        'event: session-invalid\ndata: {"code":"device.unauthorized"}\n\n',
      );
      expect((await reader.read()).done).toBe(true);
      expect(bus.subscriberCount).toBe(0);
    } finally {
      await reader.cancel();
      vi.useRealTimers();
    }
  },
);

it.each(["dining_tables", "floor_zones"])(
  "admits committed %s today events as device types only",
  async (type) => {
    const { app, bus, cookie } = await fixture(
      liveResourceTypesForModules([{ changes: CORE_CHANGE_SOURCES }]),
    );
    await installChangeFeed(suite.db, CORE_CHANGE_SOURCES);
    const { zone, table } = await withTransaction(suite.db, async (tx) => {
      const zone = await seedZone(tx, { name: "Quiet room" });
      const [table] = await tx
        .insert(diningTables)
        .values({ zoneId: zone.id, label: "Table 1", onFloor: true })
        .returning();
      return { zone, table: table! };
    });
    const unsubscribe = subscribeToChanges(changeSubscriber(bus, () => {}));
    const response = await app.request(`/api/live/events?resources=[{"type":"${type}.today"}]`, {
      headers: { cookie },
    });
    expect(response.status).toBe(200);
    const reader = response.body!.getReader();
    try {
      await reader.read();
      await withTransaction(suite.db, async (tx) => {
        if (type === "dining_tables")
          await tx
            .update(diningTables)
            .set({ todayName: "Window" })
            .where(eq(diningTables.id, table.id));
        else
          await tx.update(floorZones).set({ todayRevision: 1 }).where(eq(floorZones.id, zone.id));
      });
      expect(new TextDecoder().decode((await reader.read()).value)).toBe(
        `event: change\ndata: [{"type":"${type}.today"}]\n\n`,
      );
    } finally {
      await reader.cancel();
      unsubscribe();
      bus.close();
    }
  },
);

it("a device listening to devices hears a rename but not another check-in", async () => {
  const { app, bus, cookie, deviceId } = await fixture(
    liveResourceTypesForModules([{ changes: CORE_CHANGE_SOURCES }]),
  );
  await installChangeFeed(suite.db, CORE_CHANGE_SOURCES);
  // An earlier case may have left the feed installed, so the seeds above can still be queued.
  await withTransaction(suite.db, () => {});
  const unsubscribe = subscribeToChanges(changeSubscriber(bus, () => {}));
  const response = await app.request(
    '/api/live/events?resources=[{"type":"devices"},{"type":"printers"}]',
    { headers: { cookie } },
  );
  const reader = response.body!.getReader();
  const next = async () => new TextDecoder().decode((await reader.read()).value);
  try {
    expect(await next()).toBe("event: ready\ndata: {}\n\n");
    await withTransaction(suite.db, (tx) =>
      recordSighting(tx, deviceId, "2099-01-01T00:00:00.000Z"),
    );
    const [row] = await suite.db.select().from(devices).where(eq(devices.id, deviceId));
    expect(row!.lastSeenAt).toBe("2099-01-01T00:00:00.000Z");
    // Device events carry no id, so another type marks where the check-in's message would be.
    bus.publish({ resources: [{ type: "printers", id: "control" }] });
    expect(await next()).toBe('event: change\ndata: [{"type":"printers"}]\n\n');
    await withTransaction(suite.db, async (tx) => {
      await tx.update(devices).set({ label: "Renamed" }).where(eq(devices.id, deviceId));
    });
    expect(await next()).toBe('event: change\ndata: [{"type":"devices"}]\n\n');
  } finally {
    await reader.cancel();
    unsubscribe();
    bus.close();
  }
});

import { eq } from "drizzle-orm";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { Hono } from "hono";
import { expect, it } from "vitest";
import {
  CORE_MIGRATIONS,
  diningTables,
  floorZones,
  VENUE_SETTINGS,
  CORE_CHANGE_SOURCES,
  defineSettingsDocument,
  installChangeFeed,
  saveSettings,
  savePackRecord,
  subscribeToChanges,
  withTransaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedDevice, seedTaxpayer, seedVenue, seedZone } from "@waitron/db/testing/seed.js";
import { startManagementSession } from "@waitron/identity";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { recordSighting } from "./device-session.js";
import { LiveEvents, changeSubscriber, mountLiveApi } from "./live-api.js";
import { liveResourceTypesForModules } from "./live-resources.js";

import { BACKUP_SETTINGS } from "./backup-settings-document.js";
import { ALL_MODULES, MODULES_SETTINGS } from "./modules.js";
import { VENUE_PRINTERS } from "./venue-printers.js";

const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS],
  setup: (db) => installChangeFeed(db, CORE_CHANGE_SOURCES),
});
const document = (module: string) =>
  defineSettingsDocument({
    module,
    version: 1,
    transfers: false,
    defaults: () => ({ note: "" }),
    parse: (doc: unknown) =>
      typeof doc === "object" && doc !== null && "note" in doc && typeof doc.note === "string"
        ? { ok: true as const, doc: { note: doc.note } }
        : { ok: false as const, field: "note" },
  });
async function fixture(
  resourceTypes = liveResourceTypesForModules([
    { changes: CORE_CHANGE_SOURCES, settings: [document("venue"), document("menu")] },
  ]),
) {
  await seedTaxpayer(suite.db);
  const session = await withTransaction(suite.db, async (tx) => {
    const [person] = await seedPersons(tx, { displayName: "Manager", role: "manager" });
    return startManagementSession(tx, { method: "password", personId: person!.id });
  });
  const bus = new LiveEvents();
  const app = new Hono();
  mountLiveApi(
    app,
    {
      db: suite.db,
      bus,
      resourceTypes,
    },
    () => {},
  );
  return { app, bus, cookie: `${MANAGEMENT_COOKIE}=${session.token}` };
}
function readWithin(reader: ReadableStreamDefaultReader<Uint8Array>): Promise<string> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("no event within 5 s")), 5_000);
    reader.read().then(
      (value) => {
        clearTimeout(timer);
        resolve(new TextDecoder().decode(value.value));
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}
const path = (type: string) =>
  `/management-api/events?resources=${encodeURIComponent(JSON.stringify([{ type }]))}`;

it("a save to one module's document wakes only that module's subscribers", async () => {
  const { app, bus, cookie } = await fixture();
  const unsubscribe = subscribeToChanges(changeSubscriber(bus, () => {}));
  const readers: ReadableStreamDefaultReader<Uint8Array>[] = [];
  try {
    for (const type of ["settings.venue", "settings.menu", "settings.modules", "settings.backup"]) {
      const response = await app.request(path(type), { headers: { cookie } });
      expect(response.status).toBe(200);
      const reader = response.body!.getReader();
      readers.push(reader);
      expect(await readWithin(reader)).toContain("event: ready");
    }
    await withTransaction(suite.db, (tx) =>
      saveSettings(tx, document("menu"), {
        doc: { note: "menu changed" },
        expectedRevision: 0,
        personId: null,
      }),
    );
    expect(await readWithin(readers[1]!)).toBe(
      `event: change\ndata: [{"type":"settings.menu"}]\nid: ${bus.position}\n\n`,
    );
    await withTransaction(suite.db, (tx) =>
      saveSettings(tx, VENUE_SETTINGS, {
        doc: { ...VENUE_SETTINGS.defaults(), name: "Venue changed" },
        expectedRevision: 0,
        personId: null,
      }),
    );
    expect(await readWithin(readers[0]!)).toBe(
      `event: change\ndata: [{"type":"settings.venue"}]\nid: ${bus.position}\n\n`,
    );
    await withTransaction(suite.db, (tx) =>
      saveSettings(tx, MODULES_SETTINGS, {
        doc: { modules: { bookings: false } },
        expectedRevision: 0,
        personId: null,
      }),
    );
    expect(await readWithin(readers[2]!)).toBe(
      `event: change\ndata: [{"type":"settings.modules"}]\nid: ${bus.position}\n\n`,
    );
    await withTransaction(suite.db, (tx) =>
      saveSettings(tx, BACKUP_SETTINGS, {
        doc: {
          archive: null,
          stream: { endpoint: null, region: "eu-west-1", bucket: "copy", prefix: "" },
        },
        expectedRevision: 0,
        personId: null,
      }),
    );
    expect(await readWithin(readers[3]!)).toBe(
      `event: change\ndata: [{"type":"settings.backup"}]\nid: ${bus.position}\n\n`,
    );
  } finally {
    for (const reader of readers) await reader.cancel();
    unsubscribe();
    bus.close();
  }
}, 20_000);

it("a saved pack reaches a subscriber of settings.recovery_pack", async () => {
  const { app, bus, cookie } = await fixture(liveResourceTypesForModules(ALL_MODULES));
  const unsubscribe = subscribeToChanges(changeSubscriber(bus, () => {}));
  const response = await app.request(path("settings.recovery_pack"), { headers: { cookie } });
  expect(response.status).toBe(200);
  const reader = response.body!.getReader();
  try {
    expect(await readWithin(reader)).toContain("event: ready");
    await withTransaction(suite.db, (tx) =>
      savePackRecord(tx, {
        number: 1,
        madeAt: "2026-10-30T09:00:00.000Z",
        madeBy: null,
        cloudQr: false,
        masterKeyPack: 1,
      }),
    );
    expect(await readWithin(reader)).toBe(
      `event: change\ndata: [{"type":"settings.recovery_pack"}]\nid: ${bus.position}\n\n`,
    );
  } finally {
    await reader.cancel();
    unsubscribe();
    bus.close();
  }
});

it("a save of the venue's printers reaches a subscriber of settings.venue_printers", async () => {
  const { app, bus, cookie } = await fixture(liveResourceTypesForModules(ALL_MODULES));
  const unsubscribe = subscribeToChanges(changeSubscriber(bus, () => {}));
  const response = await app.request(path("settings.venue_printers"), { headers: { cookie } });
  expect(response.status).toBe(200);
  const reader = response.body!.getReader();
  try {
    expect(await readWithin(reader)).toContain("event: ready");
    await withTransaction(suite.db, (tx) =>
      saveSettings(tx, VENUE_PRINTERS, {
        doc: { receiptPrinterId: null, invoicePrinterId: null },
        expectedRevision: 0,
        personId: null,
      }),
    );
    expect(await readWithin(reader)).toBe(
      `event: change\ndata: [{"type":"settings.venue_printers"}]\nid: ${bus.position}\n\n`,
    );
  } finally {
    await reader.cancel();
    unsubscribe();
    bus.close();
  }
});

it("refuses a subscription to the bare settings type", async () => {
  const { app, bus, cookie } = await fixture();
  const controller = new AbortController();
  try {
    const response = await app.request(path("settings"), {
      headers: { cookie },
      signal: controller.signal,
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "resources" } },
    });
  } finally {
    controller.abort();
    bus.close();
  }
});

it.each([
  ["dining_tables", "dining_tables.today"],
  ["floor_zones", "floor_zones.today"],
  ["devices", "devices.seen"],
])(
  "delivers a committed %s quiet update only to its %s subscriber",
  async (type, quietType) => {
    const { app, bus, cookie } = await fixture();
    const zone = await withTransaction(suite.db, (tx) => seedZone(tx, { name: "Dining room" }));
    const [table] = await withTransaction(suite.db, (tx) =>
      tx
        .insert(diningTables)
        .values({ zoneId: zone.id, label: "Table 1", onFloor: true })
        .returning(),
    );
    await seedVenue(suite.db);
    const { deviceId } = await seedDevice(suite.db);
    const id = type === "dining_tables" ? table!.id : type === "devices" ? deviceId : zone.id;
    const unsubscribe = subscribeToChanges(changeSubscriber(bus, () => {}));
    const readers: ReadableStreamDefaultReader<Uint8Array>[] = [];
    try {
      for (const interest of [type, quietType]) {
        const response = await app.request(path(interest), { headers: { cookie } });
        expect(response.status).toBe(200);
        const reader = response.body!.getReader();
        readers.push(reader);
        expect(await readWithin(reader)).toContain("event: ready");
      }
      await withTransaction(suite.db, async (tx) => {
        if (type === "dining_tables")
          await tx.update(diningTables).set({ todayName: "Window" }).where(eq(diningTables.id, id));
        else if (type === "devices") await recordSighting(tx, deviceId, "2027-01-02T10:00:00.000Z");
        else await tx.update(floorZones).set({ todayRevision: 1 }).where(eq(floorZones.id, id));
      });
      expect(await readWithin(readers[1]!)).toBe(
        `event: change\ndata: [{"type":"${quietType}","id":"${id}"}]\nid: ${bus.position}\n\n`,
      );
      // The quiet event has arrived; this distinct control exposes an earlier unwanted base event.
      bus.publish({ resources: [{ type, id: "control" }] });
      expect(await readWithin(readers[0]!)).toBe(
        `event: change\ndata: [{"type":"${type}","id":"control"}]\nid: ${bus.position}\n\n`,
      );
    } finally {
      for (const reader of readers) await reader.cancel();
      unsubscribe();
      bus.close();
    }
  },
  20_000,
);

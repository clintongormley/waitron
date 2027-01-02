import { insertA4Printer } from "@waitron/db/testing/printers.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { randomUUID } from "node:crypto";
import {
  CORE_MIGRATIONS,
  staffRoles,
  deviceProfileAdmissionRoles,
  captureError,
  deviceProfiles,
  departments,
  devices,
  printers,
  withTransaction,
} from "@waitron/db";
import type { Transaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  ensureFixtureJobRole,
  seedBusinessDay,
  seedDeviceProfiles,
  seedTaxpayer,
  seedVenue,
  seedVenueSettings,
} from "@waitron/db/testing/seed.js";
import { startManagementSession } from "@waitron/identity";
import type { BuiltInRoleKey } from "@waitron/identity";
import { AppError, isAppError } from "@waitron/shared";
import { eq, isNull, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createDeviceProfile,
  deleteDeviceProfile,
  getDeviceProfile,
  getDeviceProfileWithPrinters,
  listDeviceProfiles,
  listDevices,
  readProfileStartingScreen,
  updateDeviceProfile,
} from "./device-profile-store.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });

function inTx<T>(fn: (tx: Transaction) => Promise<T>): Promise<T> {
  return withTransaction(suite.db, fn);
}

/** Through drizzle rather than raw SQL: `persons.id` and `created_at` take their value from the
 * table's `$defaultFn`, which is not a SQL DEFAULT, so a raw insert naming neither is refused
 * `NOT NULL constraint failed: persons.id`. */
async function seedSession(role: BuiltInRoleKey): Promise<string> {
  const [person] = await seedPersons(suite.db, {
    displayName: `Operator ${randomUUID()}`,
    pinHash: "seed-pin-hash",
    role,
  });
  const session = await withTransaction(suite.db, (tx) =>
    startManagementSession(tx, { method: "password", personId: person!.id }),
  );
  return session.token;
}

async function errorOf(fn: () => Promise<unknown>): Promise<AppError | string> {
  const error = await captureError(fn);
  return isAppError(error) ? error : `did not throw an AppError: ${String(error)}`;
}

async function codeOf(fn: () => Promise<unknown>): Promise<string> {
  const error = await errorOf(fn);
  return typeof error === "string" ? error : error.code;
}

async function rowCount(): Promise<number> {
  const rows = await suite.db.execute<{ n: number }>(
    sql`select count(*) as n from device_profiles`,
  );
  return rows.rows[0]!.n;
}

async function purgeProfiles(): Promise<void> {
  await suite.db.execute(sql`delete from device_profiles`);
}

/** Through drizzle, for the `$defaultFn` reason `seedSession` states. */
async function seedBoundDevice(profileId: string, active = true): Promise<string> {
  await seedVenueSettings(suite.db, {
    name: "Loc",
    invoiceLocales: ["es"],
  });
  await seedBusinessDay(suite.db, {});
  const [device] = await suite.db
    .insert(devices)
    .values({
      label: "Bound device",
      tokenHash: "scrypt$00$00",
      deviceProfileId: profileId,
      active,
    })
    .returning({ id: devices.id });
  return device!.id;
}

const NO_DRAWERS_OR_DEFAULTS = {
  cashDrawerPrinterIds: [],
  receiptPrinterDefaultId: null,
  paymentSlipPrinterDefaultId: null,
  cashDrawerPrinterDefaultId: null,
  invoicePrinterIds: [],
  invoicePrinterDefaultId: null,
};

describe("device-profile store against a real migrated database", () => {
  it("round-trips a manager-authored profile through create → get with validated capabilities", async () => {
    await seedTaxpayer(suite.db);
    const session = await seedSession("manager");
    try {
      const created = await inTx((tx) =>
        createDeviceProfile(tx, {
          managementSessionId: session,
          name: "Front counter",
          formFactor: "pos",

          capabilities: ["open-cash-drawer", "integrated-card-payment", "open-cash-drawer"],
        }),
      );
      // validateCapabilities dedupes, first-seen order preserved.
      expect(created).toEqual({
        id: created.id,
        name: "Front counter",
        formFactor: "pos",

        capabilities: ["open-cash-drawer", "integrated-card-payment"],
        inactivityTimeoutSeconds: null, // omitted on create ⇒ NULL (never)
        startingScreen: null,
        receiptPrinterIds: [],
        paymentSlipPrinterIds: [],
        cashDrawerPrinterIds: [],
        receiptPrinterDefaultId: null,
        paymentSlipPrinterDefaultId: null,
        cashDrawerPrinterDefaultId: null,
        invoicePrinterIds: [],
        invoicePrinterDefaultId: null,
      });
      const fetched = await inTx((tx) => getDeviceProfileWithPrinters(tx, created.id));
      expect(fetched).toEqual(created);
    } finally {
      await purgeProfiles();
    }
  });

  it("returns the stored empty printer lists when creating a kitchen profile", async () => {
    await seedTaxpayer(suite.db);
    const session = await seedSession("manager");
    const office = await insertA4Printer(suite.db);
    const created = await inTx((tx) =>
      createDeviceProfile(tx, {
        managementSessionId: session,
        name: "Kitchen",
        formFactor: "kds",
        capabilities: ["prepare-orders"],
        printerLists: {
          ...NO_DRAWERS_OR_DEFAULTS,
          receiptPrinterIds: [],
          paymentSlipPrinterIds: [],
          invoicePrinterIds: [office],
          invoicePrinterDefaultId: office,
        },
      }),
    );
    expect(created).toMatchObject({ invoicePrinterIds: [], invoicePrinterDefaultId: null });
    expect(await inTx((tx) => getDeviceProfileWithPrinters(tx, created.id))).toEqual(created);
  });

  it("changing an unused profile to kitchen clears omitted printer settings", async () => {
    await seedTaxpayer(suite.db);
    const session = await seedSession("manager");
    const [printer] = await suite.db
      .insert(printers)
      .values({ name: "Counter", transport: "network_tcp", host: "10.0.0.1" })
      .returning();
    const created = await inTx((tx) =>
      createDeviceProfile(tx, {
        managementSessionId: session,
        name: "Counter",
        formFactor: "pos",
        capabilities: [],
        printerLists: {
          ...NO_DRAWERS_OR_DEFAULTS,
          receiptPrinterIds: [printer!.id],
          paymentSlipPrinterIds: [],
          receiptPrinterDefaultId: printer!.id,
        },
      }),
    );
    const updated = await inTx((tx) =>
      updateDeviceProfile(tx, {
        managementSessionId: session,
        id: created.id,
        name: "Kitchen",
        formFactor: "kds",
        capabilities: [],
      }),
    );
    expect(updated).toMatchObject({
      receiptPrinterIds: [],
      paymentSlipPrinterIds: [],
      ...NO_DRAWERS_OR_DEFAULTS,
    });
    const [stored] = await suite.db
      .select({ lists: deviceProfiles.printerLists })
      .from(deviceProfiles)
      .where(eq(deviceProfiles.id, created.id));
    expect(stored!.lists).toEqual({});
    expect(await inTx((tx) => getDeviceProfileWithPrinters(tx, created.id))).toEqual(updated);
    expect(await inTx((tx) => listDeviceProfiles(tx))).toContainEqual(updated);
  });

  it("a new profile ticks every visible job role, and a new role is ticked nowhere", async () => {
    await seedTaxpayer(suite.db);
    const session = await seedSession("manager");
    const fixtureRole = await ensureFixtureJobRole(suite.db);
    const [visible] = await suite.db.insert(staffRoles).values({ name: "Waiter" }).returning();
    await suite.db.insert(staffRoles).values({ name: "Retired", hiddenAt: "2026-11-13T00:00:00Z" });
    const created = await inTx((tx) =>
      createDeviceProfile(tx, {
        managementSessionId: session,
        name: "New profile",
        formFactor: "pos",
        capabilities: [],
      }),
    );
    expect(
      await suite.db
        .select({ id: deviceProfileAdmissionRoles.staffRoleId })
        .from(deviceProfileAdmissionRoles)
        .where(eq(deviceProfileAdmissionRoles.deviceProfileId, created.id))
        .then((rows) => rows.map((row) => row.id).sort()),
    ).toEqual([fixtureRole, visible!.id].sort());
    await suite.db.insert(staffRoles).values({ name: "Chef" });
    expect(
      await suite.db
        .select({ id: deviceProfileAdmissionRoles.staffRoleId })
        .from(deviceProfileAdmissionRoles)
        .where(eq(deviceProfileAdmissionRoles.deviceProfileId, created.id))
        .then((rows) => rows.map((row) => row.id).sort()),
    ).toEqual([fixtureRole, visible!.id].sort());
  });

  it("a new kitchen profile admits no job", async () => {
    await seedTaxpayer(suite.db);
    const session = await seedSession("manager");
    const [visible] = await suite.db.insert(staffRoles).values({ name: "Waiter" }).returning();
    const create = (name: string, formFactor: "pos" | "kds") =>
      inTx((tx) =>
        createDeviceProfile(tx, {
          managementSessionId: session,
          name,
          formFactor,
          capabilities: [],
        }),
      );
    const admitted = (profileId: string) =>
      suite.db
        .select({ id: deviceProfileAdmissionRoles.staffRoleId })
        .from(deviceProfileAdmissionRoles)
        .where(eq(deviceProfileAdmissionRoles.deviceProfileId, profileId))
        .then((rows) => rows.map((row) => row.id));
    const kitchen = await create("Kitchen", "kds");
    const till = await create("Counter", "pos");
    expect(await admitted(kitchen.id)).toEqual([]);
    const visibleRoles = await suite.db
      .select({ id: staffRoles.id })
      .from(staffRoles)
      .where(isNull(staffRoles.hiddenAt))
      .then((rows) => rows.map((row) => row.id).sort());
    expect(visibleRoles).toContain(visible!.id);
    expect((await admitted(till.id)).sort()).toEqual(visibleRoles);
  });

  it("persists clock-in on operator profiles and refuses a shared display", async () => {
    await seedTaxpayer(suite.db);
    const clockSession = await seedSession("manager");
    try {
      const created = await inTx((tx) =>
        createDeviceProfile(tx, {
          managementSessionId: clockSession,
          name: "Clock POS",
          formFactor: "pos",

          capabilities: ["clock-in"],
        }),
      );
      expect((await inTx((tx) => getDeviceProfile(tx, created.id)))?.capabilities).toEqual([
        "clock-in",
      ]);
      const error = await errorOf(() =>
        inTx((tx) =>
          createDeviceProfile(tx, {
            managementSessionId: clockSession,
            name: "Clock kitchen",
            formFactor: "kds",

            capabilities: ["clock-in"],
          }),
        ),
      );
      expect(error).toMatchObject({
        code: "device_profile.invalid",
        params: { reason: "shared_display_action" },
      });
      expect(await rowCount()).toBe(1);
    } finally {
      await purgeProfiles();
    }
  });

  it("carries the device form factor through create → get → list", async () => {
    await seedTaxpayer(suite.db);
    const session = await seedSession("manager");
    const created = await inTx((tx) =>
      createDeviceProfile(tx, {
        managementSessionId: session,
        name: "Kitchen display",

        capabilities: ["prepare-orders"],
        formFactor: "kds",
      }),
    );
    expect(created).toEqual({
      id: created.id,
      name: "Kitchen display",

      capabilities: ["prepare-orders"],
      formFactor: "kds",
      inactivityTimeoutSeconds: null,
      startingScreen: null,
      receiptPrinterIds: [],
      paymentSlipPrinterIds: [],
      cashDrawerPrinterIds: [],
      receiptPrinterDefaultId: null,
      paymentSlipPrinterDefaultId: null,
      cashDrawerPrinterDefaultId: null,
      invoicePrinterIds: [],
      invoicePrinterDefaultId: null,
    });
    expect(await inTx((tx) => getDeviceProfileWithPrinters(tx, created.id))).toEqual(created);
    const listed = await inTx((tx) => listDeviceProfiles(tx));
    expect(listed).toEqual([created]);
  });

  it("round-trips a till profile's inactivity timeout and refuses one on a kitchen profile", async () => {
    await seedTaxpayer(suite.db);
    const session = await seedSession("manager");
    const handheld = await inTx((tx) =>
      createDeviceProfile(tx, {
        managementSessionId: session,
        name: "Handheld",
        formFactor: "pos",

        capabilities: [],
        inactivityTimeoutSeconds: 300,
      }),
    );
    expect(handheld.inactivityTimeoutSeconds).toBe(300);
    expect(await inTx((tx) => getDeviceProfileWithPrinters(tx, handheld.id))).toEqual(handheld);

    const error = await errorOf(() =>
      inTx((tx) =>
        createDeviceProfile(tx, {
          managementSessionId: session,
          name: "Kitchen",
          formFactor: "kds",

          capabilities: ["prepare-orders"],
          inactivityTimeoutSeconds: 1_800,
        }),
      ),
    );
    expect(typeof error).not.toBe("string");
    expect((error as AppError).code).toBe("device_profile.invalid");
    expect((error as AppError).params).toEqual({ reason: "shared_display_timeout" });
    const kitchenRows = await suite.db
      .select({ id: deviceProfiles.id })
      .from(deviceProfiles)
      .where(eq(deviceProfiles.name, "Kitchen"));
    expect(kitchenRows).toEqual([]);
  });

  it("reads a kitchen profile's stored wait as never", async () => {
    const [kitchen, till] = await seedDeviceProfiles(suite.db, [
      { name: "Kitchen", formFactor: "kds", capabilities: [], inactivityTimeoutSeconds: 1_800 },
      { name: "Till", formFactor: "pos", capabilities: [], inactivityTimeoutSeconds: 300 },
    ]);
    const kitchenRead = await inTx((tx) => getDeviceProfile(tx, kitchen!.id));
    expect(kitchenRead?.inactivityTimeoutSeconds).toBeNull();
    const kitchenWithPrinters = await inTx((tx) => getDeviceProfileWithPrinters(tx, kitchen!.id));
    expect(kitchenWithPrinters?.inactivityTimeoutSeconds).toBeNull();
    expect((await inTx((tx) => getDeviceProfile(tx, till!.id)))?.inactivityTimeoutSeconds).toBe(
      300,
    );
    expect(
      (await inTx((tx) => getDeviceProfileWithPrinters(tx, till!.id)))?.inactivityTimeoutSeconds,
    ).toBe(300);
    const listed = await inTx((tx) => listDeviceProfiles(tx));
    expect(
      listed.map((profile) => [profile.name, profile.inactivityTimeoutSeconds]).sort(),
    ).toEqual([
      ["Kitchen", null],
      ["Till", 300],
    ]);
  });

  it("lists a taxpayer's device profiles by name", async () => {
    await seedTaxpayer(suite.db);
    const session = await seedSession("manager");
    const first = await inTx((tx) =>
      createDeviceProfile(tx, {
        managementSessionId: session,
        name: "P1",
        formFactor: "pos",

        capabilities: [],
      }),
    );
    const second = await inTx((tx) =>
      createDeviceProfile(tx, {
        managementSessionId: session,
        name: "P2",
        formFactor: "pos",

        capabilities: ["prepare-orders"],
      }),
    );
    const listed = await inTx((tx) => listDeviceProfiles(tx));
    expect(listed.map((p) => p.id)).toEqual([first.id, second.id]);
    expect(listed.map((p) => p.name)).toEqual(["P1", "P2"]);
  });

  it("returns undefined for an unknown device-profile id", async () => {
    const missing = await inTx((tx) =>
      getDeviceProfile(tx, "00000000-0000-4000-8000-000000000000"),
    );
    expect(missing).toBeUndefined();
  });

  it("updates a profile's name and capabilities in place", async () => {
    await seedTaxpayer(suite.db);
    const session = await seedSession("manager");
    const created = await inTx((tx) =>
      createDeviceProfile(tx, {
        managementSessionId: session,
        name: "Original",
        formFactor: "pos",

        capabilities: [],
      }),
    );
    const updated = await inTx((tx) =>
      updateDeviceProfile(tx, {
        managementSessionId: session,
        id: created.id,
        name: "Renamed",
        formFactor: "pos",

        capabilities: ["integrated-card-payment"],
      }),
    );
    expect(updated).toEqual({
      id: created.id,
      name: "Renamed",
      formFactor: "pos",

      capabilities: ["integrated-card-payment"],
      inactivityTimeoutSeconds: null,
      startingScreen: null,
      receiptPrinterIds: [],
      paymentSlipPrinterIds: [],
      cashDrawerPrinterIds: [],
      receiptPrinterDefaultId: null,
      paymentSlipPrinterDefaultId: null,
      cashDrawerPrinterDefaultId: null,
      invoicePrinterIds: [],
      invoicePrinterDefaultId: null,
    });
    expect(await inTx((tx) => getDeviceProfileWithPrinters(tx, created.id))).toEqual(updated);
    expect(await rowCount()).toBe(1); // update, never insert a duplicate
  });

  it("deletes an unreferenced profile", async () => {
    await seedTaxpayer(suite.db);
    const session = await seedSession("manager");
    const created = await inTx((tx) =>
      createDeviceProfile(tx, {
        managementSessionId: session,
        name: "Doomed",
        formFactor: "pos",

        capabilities: [],
      }),
    );
    await inTx((tx) => deleteDeviceProfile(tx, { managementSessionId: session, id: created.id }));
    expect(await inTx((tx) => getDeviceProfile(tx, created.id))).toBeUndefined();
    expect(await rowCount()).toBe(0);
  });

  it("refuses a delete of a profile an active device holds with device_profile.in_use (409), profile survives", async () => {
    await seedTaxpayer(suite.db);
    const session = await seedSession("manager");
    const created = await inTx((tx) =>
      createDeviceProfile(tx, {
        managementSessionId: session,
        name: "Referenced",
        formFactor: "pos",

        capabilities: [],
      }),
    );
    await seedBoundDevice(created.id);
    const error = await errorOf(() =>
      inTx((tx) => deleteDeviceProfile(tx, { managementSessionId: session, id: created.id })),
    );
    expect(typeof error).not.toBe("string"); // it threw an AppError, not a raw driver refusal
    expect((error as AppError).code).toBe("device_profile.in_use");
    expect((error as AppError).params).toEqual({}); // the fact of the reference is the whole message
    expect(await rowCount()).toBe(1); // the profile survived the refused delete
  });

  it("translates a refusal by a key the device check does not read to device_profile.in_use", async () => {
    await seedTaxpayer(suite.db);
    const session = await seedSession("manager");
    const created = await inTx((tx) =>
      createDeviceProfile(tx, {
        managementSessionId: session,
        name: "Held elsewhere",
        formFactor: "pos",

        capabilities: [],
      }),
    );
    // A table this test creates itself, standing for another module's key into device_profiles.
    await suite.db.execute(
      sql`create table device_profiles_test_holder (
            profile_id text not null references device_profiles(id) on delete restrict)`,
    );
    try {
      await suite.db.execute(
        sql`insert into device_profiles_test_holder (profile_id) values (${created.id})`,
      );
      const code = await codeOf(() =>
        inTx((tx) => deleteDeviceProfile(tx, { managementSessionId: session, id: created.id })),
      );
      expect(code).toBe("device_profile.in_use");
      expect(await rowCount()).toBe(1);
    } finally {
      await suite.db.execute(sql`drop table device_profiles_test_holder`);
    }
  });

  it("retires a profile whose only device is disabled: hidden from every read, the device untouched", async () => {
    await seedTaxpayer(suite.db);
    const session = await seedSession("manager");
    const created = await inTx((tx) =>
      createDeviceProfile(tx, {
        managementSessionId: session,
        name: "Only disabled",
        formFactor: "pos",

        capabilities: [],
      }),
    );
    const deviceId = await seedBoundDevice(created.id, false);
    const other = await inTx((tx) =>
      createDeviceProfile(tx, {
        managementSessionId: session,
        name: "Other receiver",
        formFactor: "pos",
        capabilities: [],
      }),
    );
    const [department, otherDepartment] = await suite.db
      .insert(departments)
      .values([
        {
          name: "Receiving department",
          tradingName: "Receiving department",
          transferDeskProfileId: created.id,
        },
        {
          name: "Other department",
          tradingName: "Other department",
          transferDeskProfileId: other.id,
        },
      ])
      .returning({ id: departments.id });
    await inTx((tx) => deleteDeviceProfile(tx, { managementSessionId: session, id: created.id }));
    expect(
      await suite.db
        .select({ profileId: departments.transferDeskProfileId })
        .from(departments)
        .where(eq(departments.id, department!.id)),
    ).toEqual([{ profileId: null }]);
    expect(
      await suite.db
        .select({ profileId: departments.transferDeskProfileId })
        .from(departments)
        .where(eq(departments.id, otherDepartment!.id)),
    ).toEqual([{ profileId: other.id }]);
    expect(await inTx((tx) => listDeviceProfiles(tx))).toEqual([other]);
    expect(await inTx((tx) => getDeviceProfile(tx, created.id))).toBeUndefined();
    expect(await inTx((tx) => getDeviceProfileWithPrinters(tx, created.id))).toBeUndefined();
    const held = await suite.db
      .select({ active: devices.active, deviceProfileId: devices.deviceProfileId })
      .from(devices)
      .where(eq(devices.id, deviceId));
    expect(held).toEqual([{ active: false, deviceProfileId: created.id }]);
  });

  it("retires a profile whose only device is deleted, exactly as one held by a disabled device, the device untouched", async () => {
    await seedTaxpayer(suite.db);
    const session = await seedSession("manager");
    const created = await inTx((tx) =>
      createDeviceProfile(tx, {
        managementSessionId: session,
        name: "Only deleted",
        formFactor: "pos",

        capabilities: [],
      }),
    );
    // The columns `deleteDevice` (apps/server, out of this package's reach) sets on the row.
    const deviceId = await seedBoundDevice(created.id, false);
    await suite.db
      .update(devices)
      .set({ active: false, deletedAt: "2026-10-10T10:00:00.000Z", tokenHash: "" })
      .where(eq(devices.id, deviceId));
    const row = () => suite.db.execute(sql`select * from devices where id = ${deviceId}`);
    const before = (await row()).rows;

    await inTx((tx) => deleteDeviceProfile(tx, { managementSessionId: session, id: created.id }));

    expect(await inTx((tx) => listDeviceProfiles(tx))).toEqual([]);
    expect(await inTx((tx) => getDeviceProfile(tx, created.id))).toBeUndefined();
    const [retired] = await suite.db
      .select({ id: deviceProfiles.id })
      .from(deviceProfiles)
      .where(eq(deviceProfiles.id, created.id));
    expect(retired).toEqual({ id: created.id });
    expect((await row()).rows).toEqual(before);
  });

  it("frees a retired profile's name for a new profile", async () => {
    await seedTaxpayer(suite.db);
    const session = await seedSession("manager");
    const base = {
      managementSessionId: session,
      name: "Reused name",
      formFactor: "pos" as const,

      capabilities: [],
    };
    const retired = await inTx((tx) => createDeviceProfile(tx, base));
    await seedBoundDevice(retired.id, false);
    await inTx((tx) => deleteDeviceProfile(tx, { managementSessionId: session, id: retired.id }));
    const replacement = await inTx((tx) => createDeviceProfile(tx, base));
    expect(replacement.id).not.toBe(retired.id);
    expect((await inTx((tx) => listDeviceProfiles(tx))).map((p) => p.id)).toEqual([replacement.id]);
  });

  it("refuses device_profile.in_use for a profile an active device holds, and keeps it listed", async () => {
    await seedTaxpayer(suite.db);
    const session = await seedSession("manager");
    const created = await inTx((tx) =>
      createDeviceProfile(tx, {
        managementSessionId: session,
        name: "Active holder",
        formFactor: "pos",

        capabilities: [],
      }),
    );
    await seedBoundDevice(created.id);
    const code = await codeOf(() =>
      inTx((tx) => deleteDeviceProfile(tx, { managementSessionId: session, id: created.id })),
    );
    expect(code).toBe("device_profile.in_use");
    expect((await inTx((tx) => listDeviceProfiles(tx))).map((p) => p.id)).toEqual([created.id]);
  });

  it("refuses device_profile.in_use for a profile an active AND a disabled device hold, and keeps it listed", async () => {
    await seedTaxpayer(suite.db);
    const session = await seedSession("manager");
    const created = await inTx((tx) =>
      createDeviceProfile(tx, {
        managementSessionId: session,
        name: "Mixed holders",
        formFactor: "pos",

        capabilities: [],
      }),
    );
    await seedBoundDevice(created.id, false);
    await seedBoundDevice(created.id);
    const code = await codeOf(() =>
      inTx((tx) => deleteDeviceProfile(tx, { managementSessionId: session, id: created.id })),
    );
    expect(code).toBe("device_profile.in_use");
    expect((await inTx((tx) => listDeviceProfiles(tx))).map((p) => p.id)).toEqual([created.id]);
    expect(await inTx((tx) => getDeviceProfile(tx, created.id))).toBeDefined();
  });

  it("answers device_profile.not_found to a delete or an update of a retired profile", async () => {
    await seedTaxpayer(suite.db);
    const session = await seedSession("manager");
    const base = {
      managementSessionId: session,
      name: "Gone",
      formFactor: "pos" as const,

      capabilities: [],
    };
    const created = await inTx((tx) => createDeviceProfile(tx, base));
    await seedBoundDevice(created.id, false);
    await inTx((tx) => deleteDeviceProfile(tx, { managementSessionId: session, id: created.id }));
    expect(
      await codeOf(() =>
        inTx((tx) => deleteDeviceProfile(tx, { managementSessionId: session, id: created.id })),
      ),
    ).toBe("device_profile.not_found");
    expect(
      await codeOf(() =>
        inTx((tx) => updateDeviceProfile(tx, { ...base, id: created.id, name: "Revived" })),
      ),
    ).toBe("device_profile.not_found");
    expect(await inTx((tx) => listDeviceProfiles(tx))).toEqual([]);
  });

  it("frees a retired profile's printer lists", async () => {
    const session = await seedSession("manager");
    await seedVenue(suite.db, {
      name: "Loc",
      invoiceLocales: ["es"],
    });
    const [printer] = await suite.db
      .insert(printers)
      .values({ name: "Bar", transport: "network_tcp", host: "10.0.0.1" })
      .returning({ id: printers.id });
    const created = await inTx((tx) =>
      createDeviceProfile(tx, {
        managementSessionId: session,
        name: "Printers",
        formFactor: "pos",

        capabilities: [],
        printerLists: {
          receiptPrinterIds: [printer!.id],
          paymentSlipPrinterIds: [printer!.id],
          ...NO_DRAWERS_OR_DEFAULTS,
        },
      }),
    );
    await seedBoundDevice(created.id, false);
    await inTx((tx) => deleteDeviceProfile(tx, { managementSessionId: session, id: created.id }));
    const [stored] = await suite.db
      .select({ lists: deviceProfiles.printerLists })
      .from(deviceProfiles)
      .where(eq(deviceProfiles.id, created.id));
    expect(stored!.lists).toEqual({});
  });

  it("translates a form-factor change on a profile an active device uses to device_profile.in_use", async () => {
    await seedTaxpayer(suite.db);
    const session = await seedSession("manager");
    const created = await inTx((tx) =>
      createDeviceProfile(tx, {
        managementSessionId: session,
        name: "Locked",
        formFactor: "pos",

        capabilities: [],
      }),
    );
    await seedBoundDevice(created.id);
    const code = await codeOf(() =>
      inTx((tx) =>
        updateDeviceProfile(tx, {
          managementSessionId: session,
          id: created.id,
          name: "Locked",
          formFactor: "kds",

          capabilities: [],
        }),
      ),
    );
    expect(code).toBe("device_profile.in_use");
    expect((await inTx((tx) => getDeviceProfile(tx, created.id)))?.formFactor).toBe("pos");
  });

  it("passes any other trigger's refusal of an update through untranslated", async () => {
    await seedTaxpayer(suite.db);
    const session = await seedSession("manager");
    const created = await inTx((tx) =>
      createDeviceProfile(tx, {
        managementSessionId: session,
        name: "Guarded",
        formFactor: "pos",

        capabilities: [],
      }),
    );
    // A trigger this test creates itself: its refusal carries the restrict refusal's result code.
    await suite.db.execute(
      sql`create trigger device_profiles_test_guard before update on device_profiles
          begin select raise(abort, 'refused by test trigger'); end`,
    );
    try {
      const error = await captureError(() =>
        inTx((tx) =>
          updateDeviceProfile(tx, {
            managementSessionId: session,
            id: created.id,
            name: "Renamed",
            formFactor: "pos",

            capabilities: [],
          }),
        ),
      );
      expect(isAppError(error)).toBe(false);
      expect(String(error)).toContain("refused by test trigger");
    } finally {
      await suite.db.execute(sql`drop trigger device_profiles_test_guard`);
    }
  });

  it("stores a profile's printer lists on create, keeps them on an update that names none, and replaces them on one that does", async () => {
    const session = await seedSession("manager");
    await seedVenue(suite.db, {
      name: "Loc",
      invoiceLocales: ["es"],
    });
    const [p1, p2] = await suite.db
      .insert(printers)
      .values([
        { name: "Bar", transport: "network_tcp", host: "10.0.0.1" },
        { name: "Counter", transport: "network_tcp", host: "10.0.0.2" },
      ])
      .returning({ id: printers.id });
    const base = {
      managementSessionId: session,
      name: "Listed",
      formFactor: "pos" as const,

      capabilities: [],
    };
    const created = await inTx((tx) =>
      createDeviceProfile(tx, {
        ...base,
        printerLists: {
          receiptPrinterIds: [p2!.id, p1!.id],
          paymentSlipPrinterIds: [p1!.id],
          ...NO_DRAWERS_OR_DEFAULTS,
        },
      }),
    );
    expect(created.receiptPrinterIds).toEqual([p2!.id, p1!.id]);
    expect(created.paymentSlipPrinterIds).toEqual([p1!.id]);
    await inTx(async (tx) => {
      const reads = vi.spyOn(tx, "select");
      try {
        expect(await getDeviceProfileWithPrinters(tx, created.id)).toEqual(created);
        expect(reads).toHaveBeenCalledTimes(1);
      } finally {
        reads.mockRestore();
      }
    });
    expect(await inTx((tx) => listDeviceProfiles(tx))).toEqual([created]);
    expect(await inTx((tx) => getDeviceProfile(tx, created.id))).toEqual({
      id: created.id,
      name: "Listed",
      formFactor: "pos",

      capabilities: [],
      inactivityTimeoutSeconds: null,
      startingScreen: null,
    });

    const renamed = await inTx((tx) =>
      updateDeviceProfile(tx, { ...base, id: created.id, name: "Renamed" }),
    );
    expect(renamed.receiptPrinterIds).toEqual([p2!.id, p1!.id]);
    expect(renamed.paymentSlipPrinterIds).toEqual([p1!.id]);

    const emptied = await inTx((tx) =>
      updateDeviceProfile(tx, {
        ...base,
        id: created.id,
        printerLists: {
          receiptPrinterIds: [],
          paymentSlipPrinterIds: [p2!.id],
          ...NO_DRAWERS_OR_DEFAULTS,
        },
      }),
    );
    expect(emptied.receiptPrinterIds).toEqual([]);
    expect(emptied.paymentSlipPrinterIds).toEqual([p2!.id]);
    expect(await inTx((tx) => getDeviceProfileWithPrinters(tx, created.id))).toEqual(emptied);
  });

  it("lists a page printer on a profile's invoice list by its id, never as null", async () => {
    const session = await seedSession("manager");
    await seedVenue(suite.db, {
      name: "Loc",
      invoiceLocales: ["es"],
    });
    const [bar] = await suite.db
      .insert(printers)
      .values({ name: "Bar", transport: "network_tcp", host: "10.0.0.1" })
      .returning({ id: printers.id });
    const officeId = await insertA4Printer(suite.db, { name: "Office", host: "10.0.0.9" });
    const created = await inTx((tx) =>
      createDeviceProfile(tx, {
        managementSessionId: session,
        name: "Invoices",
        formFactor: "pos",

        capabilities: [],
        printerLists: {
          receiptPrinterIds: [bar!.id],
          paymentSlipPrinterIds: [],
          ...NO_DRAWERS_OR_DEFAULTS,
          invoicePrinterIds: [officeId, bar!.id],
          invoicePrinterDefaultId: officeId,
        },
      }),
    );
    const [listed] = await inTx((tx) => listDeviceProfiles(tx));
    expect(listed).toEqual(created);
    expect(listed!.invoicePrinterIds).toEqual([officeId, bar!.id]);
    expect(listed!.invoicePrinterDefaultId).toBe(officeId);
    expect(listed!.receiptPrinterIds).toEqual([bar!.id]);
  });

  it("throws device_profile.not_found when updating an absent id", async () => {
    await seedTaxpayer(suite.db);
    const session = await seedSession("manager");
    const code = await codeOf(() =>
      inTx((tx) =>
        updateDeviceProfile(tx, {
          managementSessionId: session,
          id: "00000000-0000-4000-8000-000000000000",
          name: "Ghost",
          formFactor: "pos",

          capabilities: [],
        }),
      ),
    );
    expect(code).toBe("device_profile.not_found");
  });

  it("throws device_profile.not_found when deleting an absent id", async () => {
    await seedTaxpayer(suite.db);
    const session = await seedSession("manager");
    const code = await codeOf(() =>
      inTx((tx) =>
        deleteDeviceProfile(tx, {
          managementSessionId: session,
          id: "00000000-0000-4000-8000-000000000000",
        }),
      ),
    );
    expect(code).toBe("device_profile.not_found");
  });

  it("refuses a create from a staff-role session — the authorizeManager gate (differential)", async () => {
    await seedTaxpayer(suite.db);
    const staffSession = await seedSession("staff");
    const code = await codeOf(() =>
      inTx((tx) =>
        createDeviceProfile(tx, {
          managementSessionId: staffSession,
          name: "Nope",
          formFactor: "pos",

          capabilities: [],
        }),
      ),
    );
    expect(code).toBe("authorization.not_permitted");
    expect(await rowCount()).toBe(0); // the gate ran before the write
  });

  it("rejects an unknown capability with device_profile.invalid {bad_capabilities} before any INSERT", async () => {
    await seedTaxpayer(suite.db);
    const session = await seedSession("manager");
    // A manager passes the gate, so this refusal is validation's.
    const error = await errorOf(() =>
      inTx((tx) =>
        createDeviceProfile(tx, {
          managementSessionId: session,
          name: "Bad caps",
          formFactor: "pos",

          capabilities: ["not-a-flag"],
        }),
      ),
    );
    expect(typeof error).not.toBe("string");
    expect((error as AppError).code).toBe("device_profile.invalid");
    expect((error as AppError).params).toEqual({ reason: "bad_capabilities" });
    expect(await rowCount()).toBe(0); // validate threw before the INSERT
  });

  it("translates a duplicate name to device_profile.name_taken (clean 409), no second row", async () => {
    await seedTaxpayer(suite.db);
    const session = await seedSession("manager");
    await inTx((tx) =>
      createDeviceProfile(tx, {
        managementSessionId: session,
        name: "Twin",
        formFactor: "pos",

        capabilities: [],
      }),
    );
    const code = await codeOf(() =>
      inTx((tx) =>
        createDeviceProfile(tx, {
          managementSessionId: session,
          name: "Twin",
          formFactor: "pos",

          capabilities: [],
        }),
      ),
    );
    expect(code).toBe("device_profile.name_taken");
    expect(await rowCount()).toBe(1); // the duplicate never landed
  });

  it("translates a duplicate name on UPDATE to device_profile.name_taken", async () => {
    await seedTaxpayer(suite.db);
    const session = await seedSession("manager");
    await inTx((tx) =>
      createDeviceProfile(tx, {
        managementSessionId: session,
        name: "Keep",
        formFactor: "pos",

        capabilities: [],
      }),
    );
    const second = await inTx((tx) =>
      createDeviceProfile(tx, {
        managementSessionId: session,
        name: "Move",
        formFactor: "pos",

        capabilities: [],
      }),
    );
    const code = await codeOf(() =>
      inTx((tx) =>
        updateDeviceProfile(tx, {
          managementSessionId: session,
          id: second.id,
          name: "Keep", // collides with the first profile's name
          formFactor: "pos",

          capabilities: [],
        }),
      ),
    );
    expect(code).toBe("device_profile.name_taken");
  });
});

describe("a profile's starting screen and shared-display actions", () => {
  let managerSession: string;

  beforeEach(async () => {
    managerSession = await seedSession("manager");
  });

  const till = (name: string, capabilities: string[], startingScreen?: unknown) =>
    inTx((tx) =>
      createDeviceProfile(tx, {
        managementSessionId: managerSession,
        name,
        formFactor: "pos",

        capabilities,
        ...(startingScreen === undefined ? {} : { startingScreen }),
      }),
    );

  it("stores a starting screen the profile shows, and reads null when none was given", async () => {
    try {
      const expo = await till("Pass", ["show-expo", "take-orders"], "show-expo");
      const plain = await till("Plain", ["show-expo"]);
      expect(await inTx((tx) => readProfileStartingScreen(tx, expo.id))).toBe("show-expo");
      expect(await inTx((tx) => readProfileStartingScreen(tx, plain.id))).toBeNull();
    } finally {
      await purgeProfiles();
    }
  });

  it("reads null for a stored starting screen that is not a navigation screen", async () => {
    try {
      const [row] = await seedDeviceProfiles(suite.db, {
        name: "Written directly",
        formFactor: "pos",
        capabilities: ["show-expo", "run-the-pass"],
        startingScreen: "run-the-pass",
      });
      const [other] = await seedDeviceProfiles(suite.db, {
        name: "Unknown screen",
        formFactor: "pos",
        startingScreen: "counter",
      });
      expect(await inTx((tx) => readProfileStartingScreen(tx, row!.id))).toBeNull();
      expect(await inTx((tx) => readProfileStartingScreen(tx, other!.id))).toBeNull();
    } finally {
      await purgeProfiles();
    }
  });

  it("refuses a starting screen the profile does not show, writing nothing", async () => {
    try {
      const error = await errorOf(() => till("Pass", ["show-station"], "show-expo"));
      expect(typeof error === "string" ? error : [error.code, error.params]).toEqual([
        "device_profile.invalid",
        { reason: "bad_starting_screen" },
      ]);
      expect(await rowCount()).toBe(0);
    } finally {
      await purgeProfiles();
    }
  });

  it("keeps the starting screen when an update omits it, and clears it on null", async () => {
    try {
      const created = await till("Pass", ["show-expo"], "show-expo");
      const update = (startingScreen?: unknown) =>
        inTx((tx) =>
          updateDeviceProfile(tx, {
            managementSessionId: managerSession,
            id: created.id,
            name: "Pass",
            formFactor: "pos",

            capabilities: ["show-expo", "show-schedule"],
            ...(startingScreen === undefined ? {} : { startingScreen }),
          }),
        );
      await update();
      expect(await inTx((tx) => readProfileStartingScreen(tx, created.id))).toBe("show-expo");
      await update("show-schedule");
      expect(await inTx((tx) => readProfileStartingScreen(tx, created.id))).toBe("show-schedule");
      await update(null);
      expect(await inTx((tx) => readProfileStartingScreen(tx, created.id))).toBeNull();
    } finally {
      await purgeProfiles();
    }
  });

  it("refuses an update that hides the starting screen, leaving the profile as it was", async () => {
    try {
      const created = await till("Pass", ["show-expo", "take-orders"], "show-expo");
      const error = await errorOf(() =>
        inTx((tx) =>
          updateDeviceProfile(tx, {
            managementSessionId: managerSession,
            id: created.id,
            name: "Pass",
            formFactor: "pos",

            capabilities: ["take-orders"],
          }),
        ),
      );
      expect(typeof error === "string" ? error : error.params).toEqual({
        reason: "bad_starting_screen",
      });
      expect((await inTx((tx) => getDeviceProfile(tx, created.id)))!.capabilities).toEqual([
        "show-expo",
        "take-orders",
      ]);
      expect(await inTx((tx) => readProfileStartingScreen(tx, created.id))).toBe("show-expo");
    } finally {
      await purgeProfiles();
    }
  });

  it("refuses a kitchen display a payment or drawer action on create and update", async () => {
    try {
      const kds = (capabilities: string[]) =>
        inTx((tx) =>
          createDeviceProfile(tx, {
            managementSessionId: managerSession,
            name: `Kitchen ${capabilities.join()}`,
            formFactor: "kds",

            capabilities,
          }),
        );
      for (const flag of ["take-cash", "hand-keyed-card-payment", "open-cash-drawer"]) {
        const error = await errorOf(() => kds([flag]));
        expect(typeof error === "string" ? error : error.params).toEqual({
          reason: "shared_display_action",
        });
      }
      const taking = await kds(["take-orders", "hand-over-orders"]);
      expect(taking.capabilities).toEqual(["take-orders", "hand-over-orders"]);
      const created = await kds(["prepare-orders"]);
      const error = await errorOf(() =>
        inTx((tx) =>
          updateDeviceProfile(tx, {
            managementSessionId: managerSession,
            id: created.id,
            name: created.name,
            formFactor: "kds",

            capabilities: ["integrated-card-payment"],
          }),
        ),
      );
      expect(typeof error === "string" ? error : error.params).toEqual({
        reason: "shared_display_action",
      });
    } finally {
      await purgeProfiles();
    }
  });
});

describe("what can refuse a write to device_profiles", () => {
  // Migrates core's set only: a key from another set (payments' card-reader keys) is not seen.
  it("has two ordering keys out of device_profiles and one key into it that can refuse", async () => {
    const { rows } = await suite.db.execute<{
      child: string;
      column: string;
      parent: string;
      on_delete: string;
    }>(sql`
      select m.name as child, f."from" as column, f."table" as parent, f.on_delete
      from sqlite_master m join pragma_foreign_key_list(m.name) f
      where m.type = 'table' and (f."table" = 'device_profiles' or m.name = 'device_profiles')
      order by child, column`);
    expect(rows).toEqual([
      {
        child: "departments",
        column: "transfer_desk_profile_id",
        parent: "device_profiles",
        on_delete: "SET NULL",
      },
      {
        child: "device_approved_profiles",
        column: "device_profile_id",
        parent: "device_profiles",
        on_delete: "CASCADE",
      },
      {
        child: "device_profile_admission_roles",
        column: "device_profile_id",
        parent: "device_profiles",
        on_delete: "CASCADE",
      },
      {
        child: "device_profiles",
        column: "order_department_id",
        parent: "departments",
        on_delete: "NO ACTION",
      },
      {
        child: "device_profiles",
        column: "order_starting_zone_id",
        parent: "floor_zones",
        on_delete: "NO ACTION",
      },
      {
        child: "devices",
        column: "device_profile_id",
        parent: "device_profiles",
        on_delete: "RESTRICT",
      },
    ]);
  });
});

describe("listDevices", () => {
  it("lists active, undeleted devices newest-enrolled first with their profile's form factor and retirement", async () => {
    const [till, kds] = await seedDeviceProfiles(suite.db, [
      { name: "Till", formFactor: "pos", capabilities: [] },
      {
        name: "Kitchen",
        formFactor: "kds",
        capabilities: [],
        retiredAt: "2026-11-01T09:00:00.000Z",
      },
    ]);
    const device = (values: Partial<typeof devices.$inferInsert>) =>
      suite.db
        .insert(devices)
        .values({ label: "Device", tokenHash: "seeded", deviceProfileId: till!.id, ...values })
        .returning({ id: devices.id })
        .then(([row]) => row!.id);
    const older = await device({ label: "Older", enrolledAt: "2026-11-01T10:00:00.000Z" });
    const newer = await device({
      label: "Newer",
      deviceProfileId: kds!.id,
      enrolledAt: "2026-11-02T10:00:00.000Z",
      lastSeenAt: "2026-11-02T11:00:00.000Z",
      batteryLevel: 40,
      batteryCharging: true,
      batteryReportedAt: "2026-11-02T11:00:00.000Z",
    });
    await device({ label: "Inactive", active: false, enrolledAt: "2026-11-03T10:00:00.000Z" });
    await device({
      label: "Deleted",
      active: false,
      deletedAt: "2026-11-04T10:00:00.000Z",
      enrolledAt: "2026-11-04T09:00:00.000Z",
    });

    expect(await inTx((tx) => listDevices(tx))).toEqual([
      {
        id: newer,
        formFactor: "kds",
        profileRetiredAt: "2026-11-01T09:00:00.000Z",
        deviceProfileId: kds!.id,
        receiptPrinterId: null,
        paymentSlipPrinterId: null,
        cashDrawerPrinterId: null,
        label: "Newer",
        active: true,
        lastSeenAt: "2026-11-02T11:00:00.000Z",
        batteryLevel: 40,
        batteryCharging: true,
        batteryReportedAt: "2026-11-02T11:00:00.000Z",
        enrolledAt: "2026-11-02T10:00:00.000Z",
      },
      {
        id: older,
        formFactor: "pos",
        profileRetiredAt: null,
        deviceProfileId: till!.id,
        receiptPrinterId: null,
        paymentSlipPrinterId: null,
        cashDrawerPrinterId: null,
        label: "Older",
        active: true,
        lastSeenAt: null,
        batteryLevel: null,
        batteryCharging: null,
        batteryReportedAt: null,
        enrolledAt: "2026-11-01T10:00:00.000Z",
      },
    ]);
  });
});

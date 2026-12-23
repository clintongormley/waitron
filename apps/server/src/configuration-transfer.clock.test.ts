import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import {
  dayCutoverChanges,
  departments,
  deviceProfiles,
  menuPeriods,
  readBusinessDayRevision,
  settings,
  withTransaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { getDeviceProfile, profileAllows } from "@waitron/layouts";
import { persons } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { planVenue, type VenueRequest } from "@waitron/provisioning";
import { applyAllocatedTestVenue as applyVenue } from "@waitron/provisioning/testing/allocated-venue";
import { replaceMenuWeek, resolveDepartmentService, saveSpecialDay } from "@waitron/venue-service";
import { ALL_MODULES } from "./modules.js";
import { createClockVenue, type ClockVenue } from "./testing/clock-venue.js";
import { schemaVersionsByModule } from "./backup-manifest.js";
import {
  buildConfigurationBundle,
  exportConfigurationTables,
  importConfigurationTables,
} from "./configuration-transfer.js";

const source = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
const target = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });

const importRequest: VenueRequest = {
  country: "ES",
  taxId: "B20202020",
  legalName: "Imported SL",
  name: "Imported venue",
  fiscalTerritory: "ES-common",
  invoiceLocales: ["es-ES"],
  addressLine1: "Calle Mayor 2",
  addressLine2: null,
  postalCode: "28013",
  city: "Madrid",
  province: "Madrid",
  timeZone: "Europe/Madrid",
  dayCutover: "05:00",
  seriesCode: "A",
  correctiveSeriesCode: "R",
  admin: {
    displayName: "Owner",
    pinHash: "scrypt$00$00",
    passwordHash: "scrypt$00$00",
    email: "owner@example.test",
  },
};

async function exportedBundle(venue: ClockVenue, at: Date) {
  const versions = await schemaVersionsByModule(
    { venue: source.db, node: source.node },
    ALL_MODULES,
  );
  const exported = await exportConfigurationTables(source.db, ALL_MODULES);
  const [operator] = await source.db
    .select({ id: persons.id })
    .from(persons)
    .where(eq(persons.email, "owner@example.test"));
  const bundle = {
    ...(await buildConfigurationBundle(
      source.db,
      { ...venue.cfg, sourceOperatorId: operator!.id },
      ALL_MODULES,
      at,
      versions,
    )),
    ...exported,
  };
  return { bundle, versions };
}

it("round-trips the clock-in capability and still refuses a shared display", async () => {
  const at = new Date("2026-01-05T09:00:00Z");
  const venue = await createClockVenue(source.db, () => at);
  const { bundle, versions } = await exportedBundle(venue, at);
  await applyVenue(planVenue(importRequest, ALL_MODULES), {
    db: target.db,
    modules: ALL_MODULES,
    beforeCommit: (tx) => importConfigurationTables(tx, bundle, ALL_MODULES, versions),
  });
  await withTransaction(target.db, async (tx) => {
    const [clock] = await tx
      .select({ id: deviceProfiles.id })
      .from(deviceProfiles)
      .where(eq(deviceProfiles.name, "Clock only"));
    const imported = await getDeviceProfile(tx, clock!.id);
    expect(imported!.id).not.toBe(venue.profileId);
    expect(imported!.capabilities).toEqual(["clock-in"]);
    expect(profileAllows(imported!, "clock-in")).toBe(true);
    const [kitchen] = await tx
      .select({ id: deviceProfiles.id })
      .from(deviceProfiles)
      .where(eq(deviceProfiles.formFactor, "kds"));
    await tx
      .update(deviceProfiles)
      .set({ capabilities: ["clock-in"] })
      .where(eq(deviceProfiles.id, kitchen!.id));
    expect(profileAllows((await getDeviceProfile(tx, kitchen!.id))!, "clock-in")).toBe(false);
  });
});

it.each(["request", "artifact"] as const)(
  "validates the %s zone independently during configuration provisioning",
  async (invalidSide) => {
    const at = new Date("2026-01-05T09:00:00Z");
    const venue = await createClockVenue(source.db, () => at);
    const versions = await schemaVersionsByModule(
      { venue: source.db, node: source.node },
      ALL_MODULES,
    );
    const exported = await exportConfigurationTables(source.db, ALL_MODULES);
    const [operator] = await source.db
      .select({ id: persons.id })
      .from(persons)
      .where(eq(persons.email, "owner@example.test"));
    const bundle = {
      ...(await buildConfigurationBundle(
        source.db,
        { ...venue.cfg, sourceOperatorId: operator!.id },
        ALL_MODULES,
        at,
        versions,
      )),
      ...exported,
    };
    const request: VenueRequest = {
      country: "ES",
      taxId: "B20202020",
      legalName: "Imported restaurant",
      name: "Imported venue",
      fiscalTerritory: "ES-common",
      invoiceLocales: ["es-ES"],
      addressLine1: "Main street 2",
      addressLine2: null,
      postalCode: "28013",
      city: "Madrid",
      province: "Madrid",
      timeZone: "Europe/Madrid",
      dayCutover: "05:00",
      seriesCode: "A",
      correctiveSeriesCode: "R",
      admin: {
        displayName: "Owner",
        pinHash: "scrypt$00$00",
        passwordHash: "scrypt$00$00",
        email: "owner@example.test",
      },
    };
    if (invalidSide === "request") request.timeZone = "Europe/London";
    else bundle.venue.timeZone = "Europe/London";
    const run = async () =>
      applyVenue(planVenue(request, ALL_MODULES), {
        db: target.db,
        modules: ALL_MODULES,
        beforeCommit: (tx) => importConfigurationTables(tx, bundle, ALL_MODULES, versions),
      });
    const refusal = await run().catch((error: unknown) => error);
    expect(await target.db.select().from(settings).where(eq(settings.module, "venue"))).toEqual([]);
    expect(await target.db.select().from(persons)).toEqual([]);
    expect(refusal).toMatchObject({
      code: "venue.time_zone_invalid",
      params: { reason: "country" },
    });
  },
);

it("keeps whole days open all day under another day start, in the file and in the venue importing it", async () => {
  const at = new Date("2026-01-05T09:00:00Z");
  const venue = await createClockVenue(source.db, () => at);
  await withTransaction(source.db, async (tx) => {
    const [period] = await tx.select().from(menuPeriods);
    const slots = [{ periodId: period!.id, startsAt: "05:00", endsAt: "05:00" }];
    await replaceMenuWeek(
      tx,
      period!.departmentId,
      [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, slots })),
      at,
      await readBusinessDayRevision(tx),
    );
    await tx
      .insert(dayCutoverChanges)
      .values({ effectiveBusinessDay: "2026-01-02", dayCutover: "07:00:00" });
  });
  const { bundle, versions } = await exportedBundle(venue, at);
  expect(bundle.venue.dayCutover).toBe("07:00:00");
  await applyVenue(planVenue({ ...importRequest, dayCutover: "04:00" }, ALL_MODULES), {
    db: target.db,
    modules: ALL_MODULES,
    beforeCommit: (tx) => importConfigurationTables(tx, bundle, ALL_MODULES, versions),
  });
  await withTransaction(target.db, async (tx) => {
    const [department] = await tx.select({ id: departments.id }).from(departments);
    for (const time of ["02:59", "03:30", "12:00", "20:00"])
      expect(
        await resolveDepartmentService(tx, department!.id, new Date(`2026-01-10T${time}:00Z`)),
        time,
      ).toMatchObject({ open: true, orderableMenuIds: [expect.any(String)] });
  });
});

it("imports a whole-day closure on a day whose start the clocks skip, and keeps it closed", async () => {
  const at = new Date("2026-01-05T09:00:00Z");
  const venue = await createClockVenue(source.db, () => at);
  await withTransaction(source.db, async (tx) => {
    const [period] = await tx.select().from(menuPeriods);
    const { departmentId, id: periodId } = period!;
    const revision = await readBusinessDayRevision(tx);
    const slots = [{ periodId, startsAt: "05:00", endsAt: "05:00" }];
    await replaceMenuWeek(
      tx,
      departmentId,
      [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, slots })),
      at,
      revision,
    );
    const date = "2026-03-29";
    await saveSpecialDay(
      tx,
      null,
      {
        name: "Repairs",
        repeatsYearly: false,
        dates: [{ date, closedAllDay: false }],
        paint: [
          {
            departmentId,
            date,
            ranges: [{ periodId: null, startsAt: "05:00", endsAt: "05:00" }],
          },
        ],
      },
      at,
      revision,
    );
    await tx
      .insert(dayCutoverChanges)
      .values({ effectiveBusinessDay: "2026-01-02", dayCutover: "02:30:00" });
  });
  const { bundle, versions } = await exportedBundle(venue, at);
  expect(bundle.venue.dayCutover).toBe("02:30:00");
  await applyVenue(planVenue({ ...importRequest, dayCutover: "04:00" }, ALL_MODULES), {
    db: target.db,
    modules: ALL_MODULES,
    beforeCommit: (tx) => importConfigurationTables(tx, bundle, ALL_MODULES, versions),
  });
  await withTransaction(target.db, async (tx) => {
    const [department] = await tx.select({ id: departments.id }).from(departments);
    for (const [instant, open] of [
      ["2026-03-28T12:00:00Z", true],
      ["2026-03-29T03:00:00Z", false],
      ["2026-03-29T12:00:00Z", false],
      ["2026-03-30T01:00:00Z", false],
      ["2026-03-30T12:00:00Z", true],
    ] as const)
      expect(
        (await resolveDepartmentService(tx, department!.id, new Date(instant))).open,
        instant,
      ).toBe(open);
  });
});

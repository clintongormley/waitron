import { expect, it } from "vitest";
import { floorZones, menuPeriods, saveSettings, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { planVenue } from "@waitron/provisioning";
import { applyHistoricalTestVenue } from "@waitron/provisioning/testing/allocated-venue";
import {
  COLLECTION_SETTINGS,
  menuState,
  readBusinessDayScheduleRevision,
  readCollectionTimes,
  replaceMenuWeek,
  resolveDepartmentService,
  saveSpecialDay,
} from "@waitron/venue-service";
import { configurationImport } from "./configuration-transfer.js";
import { currentGuestMenu } from "./guest-table.js";
import { ALL_MODULES } from "./modules.js";
import { practiceRequest, practiceVenue, setUpImporting } from "./testing/practice-export.js";
import { buildMenuDocument, menuDocumentHash, publishMenu } from "@waitron/menu";
import { useTestProducer } from "./testing/test-producer.js";

useTestProducer();
const source = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
const target = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });

it.each(["08:00", "12:00"])(
  "refuses a %s start and keeps staff, guests and pickup hours at the original start",
  async (dayCutover) => {
    const practice = await practiceVenue(source);
    const whole = dayCutover === "08:00";
    const { zoneId, departmentId } = await withTransaction(source.db, async (tx) => {
      const [period] = await tx.select().from(menuPeriods);
      const { id: zoneId } = (await tx.select().from(floorZones)).find(
        (z) => z.departmentId === period!.departmentId && z.isCounterDefault,
      )!;
      const menuId = period!.menuId!;
      const { document } = await buildMenuDocument(tx, menuId);
      await publishMenu(tx, menuId, menuDocumentHash(document), practice.administrator);
      const startsAt = whole ? "06:00" : "10:00";
      const slots = [{ periodId: period!.id, startsAt, endsAt: whole ? startsAt : "00:00" }];
      await replaceMenuWeek(
        tx,
        period!.departmentId,
        [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, slots })),
        new Date("2026-12-28T12:00Z"),
        await readBusinessDayScheduleRevision(tx),
      );
      await saveSettings(tx, COLLECTION_SETTINGS, {
        personId: null,
        expectedRevision: 0,
        doc: {
          [period!.departmentId]: {
            enabled: true,
            zoneId,
            preparationMinutes: 15,
            intervalMinutes: 15,
            limit: 6,
          },
        },
      });
      return { zoneId, departmentId: period!.departmentId };
    });
    const check = (suite: typeof source) =>
      withTransaction(suite.db, async (tx) => {
        for (const time of ["11:00", "13:00", "23:30", "00:00"]) {
          const at = new Date("2026-12-28T" + time + ":00+01:00");
          const open = whole || time !== "00:00";
          expect((await resolveDepartmentService(tx, departmentId, at)).open, time).toBe(open);
          expect((await currentGuestMenu(tx, zoneId, at)).state, time).toBe(
            open ? "open" : "outside_hours",
          );
          if (open)
            expect((await readCollectionTimes(tx, at, { live: false })).times[0]?.wantedAt).toBe(
              new Date(at.getTime() + 900000).toISOString(),
            );
        }
      });
    await check(source);
    const bundle = await practice.exported();
    const venue = practiceRequest();
    await expect(
      configurationImport({ bundle }, { venue: target.db, node: target.node }, ALL_MODULES, {
        venue: { ...venue, dayCutover },
        environment: "preproduction",
      }),
    ).rejects.toMatchObject({ code: "setup.request_invalid", params: { field: "dayCutover" } });
    const deps = await configurationImport(
      { bundle },
      { venue: target.db, node: target.node },
      ALL_MODULES,
      { venue, environment: "preproduction" },
    );
    await applyHistoricalTestVenue(planVenue(venue, ALL_MODULES), {
      db: target.db,
      modules: ALL_MODULES,
      ...deps,
    });
    await check(target);
  },
);

it("closes a special day ending at 02:30 at the spring jump, before and after transfer", async () => {
  const practice = await practiceVenue(source);
  const [period] = await source.db.select().from(menuPeriods);
  const { departmentId, id: periodId } = period!;
  const { id: zoneId } = (await source.db.select().from(floorZones)).find(
    (zone) => zone.departmentId === departmentId && zone.isCounterDefault,
  )!;
  const date = "2027-03-27";
  await withTransaction(source.db, async (tx) => {
    await saveSpecialDay(
      tx,
      null,
      {
        name: "Late supper",
        repeatsYearly: false,
        dates: [{ date, closedAllDay: false }],
        paint: [{ departmentId, date, ranges: [{ periodId, startsAt: "22:00", endsAt: "02:30" }] }],
      },
      new Date("2026-12-20T12:00Z"),
      await readBusinessDayScheduleRevision(tx),
    );
  });
  const check = (suite: typeof source) =>
    withTransaction(suite.db, async (tx) => {
      const service = async (time: string) => (await menuState(tx, zoneId, new Date(time))).service;
      expect(await service("2027-03-28T01:59:59+01:00")).toMatchObject({
        open: true,
        periodName: period!.name,
      });
      expect((await service("2027-03-28T03:00:00+02:00")).open).toBe(false);
    });
  await check(source);
  await setUpImporting(target, practice.importInto(await practice.exported()));
  await check(target);
});

import { seedTableTypes } from "./provisioning-table-types.js";
import { and, asc, eq, isNull, ne, sql } from "drizzle-orm";
import {
  getCountryPack,
  resolveInstalledStartingContentLanguages,
  starterName,
  starterNames,
} from "@waitron/country-packs";
import {
  departments,
  deviceProfiles,
  floorZones,
  kitchenCourses,
  readTaxpayer,
  readVenue,
} from "@waitron/db";
import type { ModuleProvisioning } from "@waitron/module";
import { setProfileServiceScope } from "./profile-access.js";
import { placeOpenPeriod } from "./menu-timetable.js";
import { ensureDefaultSeasons } from "./seasons.js";
import { STARTER_COURSE_NAMES, STARTER_ZONE_NAMES } from "./starter-content.js";
import { readStarterStaffLanguage } from "./starter-language.js";
import { readDefaultMenuId } from "@waitron/menu";

export const COUNTER_ZONE_NAME = "Counter";

export const VENUE_SERVICE_PROVISIONING: ModuleProvisioning = {
  seed: {
    summary:
      "Create the default department with its country courses, counter zone and four seasons, and give Counter its department and starting zone",
    async run(tx, _node, _operation, options) {
      const staffLanguage = options?.staffLanguage ?? (await readStarterStaffLanguage(tx));
      const venue = await readVenue(tx);
      // Through the insert builder: `id` and `created_at` are `$defaultFn` generators, which only
      // the builder runs. Read-then-insert is safe because a seed runs inside `withTransaction`,
      // which holds the file's write lock for its whole body.
      const existingDepartment = await tx
        .select({ id: departments.id })
        .from(departments)
        .where(and(eq(departments.isDefault, true), eq(departments.active, true)))
        .limit(1);
      let departmentId = existingDepartment[0]?.id;
      if (departmentId === undefined) {
        await tx
          .update(departments)
          .set({ isDefault: false })
          .where(eq(departments.isDefault, true));
        const [replacement] = await tx
          .select({ id: departments.id })
          .from(departments)
          .where(eq(departments.active, true))
          .orderBy(asc(departments.name), asc(departments.id))
          .limit(1);
        if (replacement !== undefined) departmentId = replacement.id;
        else {
          const [inserted] = await tx
            .insert(departments)
            .values({
              name: venue.name,
              tradingName: venue.name,
              isDefault: true,
            })
            .returning({ id: departments.id });
          departmentId = inserted!.id;
          await seedTableTypes(tx, departmentId, staffLanguage);
          const taxpayer = await readTaxpayer(tx);
          const courses =
            taxpayer === null ? [] : (getCountryPack(taxpayer.country)?.starterCourses ?? []);
          if (courses.length > 0) {
            const { languages } = resolveInstalledStartingContentLanguages({
              country: taxpayer?.country,
              area: venue.province,
            });
            await tx.insert(kitchenCourses).values(
              courses.map(({ name, starterKey, heldUntilFired, fireAnyTime }, displayOrder) => ({
                name: starterName(STARTER_COURSE_NAMES, name, staffLanguage),
                customerNames: starterNames(STARTER_COURSE_NAMES, name, languages),
                starterKey: starterKey ?? null,
                displayOrder,
                heldUntilFired,
                fireAnyTime,
              })),
            );
          }
        }
        await tx
          .update(departments)
          .set({ isDefault: true })
          .where(eq(departments.id, departmentId));
      }
      const existing = await tx
        .select({ zoneId: floorZones.id })
        .from(floorZones)
        .innerJoin(departments, eq(departments.id, floorZones.departmentId))
        .where(
          and(
            eq(floorZones.isCounterDefault, true),
            eq(floorZones.active, true),
            eq(departments.active, true),
          ),
        )
        .limit(1);
      if (existing.length === 0) {
        await tx
          .update(floorZones)
          .set({ isCounterDefault: false })
          .where(eq(floorZones.isCounterDefault, true));
        await tx
          .insert(floorZones)
          .values({
            name: starterName(STARTER_ZONE_NAMES, COUNTER_ZONE_NAME, staffLanguage),
            orderStart: "counter",
            active: true,
            departmentId,
            isCounterDefault: true,
          })
          .onConflictDoUpdate({
            target: [floorZones.name],
            targetWhere: sql`${floorZones.active} = 1`,
            set: { departmentId, isCounterDefault: true },
          });
      }
      const policy = await tx
        .select({
          zoneId: floorZones.id,
          departmentId: floorZones.departmentId,
        })
        .from(floorZones)
        .innerJoin(departments, eq(departments.id, floorZones.departmentId))
        .where(
          and(
            eq(floorZones.isCounterDefault, true),
            eq(floorZones.active, true),
            eq(departments.active, true),
          ),
        )
        .limit(1);
      const zoneId = policy[0]!.zoneId;
      await ensureDefaultSeasons(tx, staffLanguage);
      const menuId = await readDefaultMenuId(tx);
      if (menuId !== null) {
        const counterDepartmentId = policy[0]!.departmentId;
        await placeOpenPeriod(tx, counterDepartmentId, menuId, staffLanguage);
      }
      // Waiter stays unlimited so staff can reach every zone.
      const unscoped = (
        await tx
          .select({
            id: deviceProfiles.id,
            capabilities: deviceProfiles.capabilities,
            starter: deviceProfiles.starter,
          })
          .from(deviceProfiles)
          .where(
            and(
              isNull(deviceProfiles.retiredAt),
              ne(deviceProfiles.formFactor, "kds"),
              isNull(deviceProfiles.orderDepartmentId),
            ),
          )
      ).filter(
        ({ capabilities, starter }) =>
          starter !== "waiter" && (capabilities as string[]).includes("take-orders"),
      );
      for (const { id } of unscoped) {
        await setProfileServiceScope(tx, id, {
          departmentId: policy[0]!.departmentId,
          allowedZoneIds: null,
          startingZoneId: zoneId,
        });
      }
      return "default department and counter zone ready";
    },
  },
};

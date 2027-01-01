import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { businessDayAt } from "@waitron/shared";
import {
  CORE_MIGRATIONS,
  departments,
  menus,
  openingHours,
  readVenueClock,
  withTransaction,
  type Database,
} from "@waitron/db";
import { seedNode, seedVenue } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seatBookingWindow } from "./floor-layout-due.js";
import { replaceMenuWeek, resolveDepartmentService } from "./menu-timetable.js";
import { paintStretch } from "./paint-model.js";
import { VENUE_SERVICE_PROVISIONING } from "./provisioning.js";
import { readBusinessDayScheduleRevision } from "./business-day-schedule.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });
let db: Database;
beforeAll(() => {
  db = suite.db;
});

/** A venue as setup leaves it; returns its one department and menu. */
async function newVenue(dayCutover: string) {
  const [menu] = await db.insert(menus).values({ name: "Menu" }).returning({ id: menus.id });
  await seedVenue(db, {
    invoiceLocales: ["en-GB"],
    timeZone: "Europe/Madrid",
    dayCutover,
    defaultMenuId: menu!.id,
  });
  const node = { nodeId: await seedNode(db) };
  await withTransaction(db, (tx) => VENUE_SERVICE_PROVISIONING.seed!.run(tx, node));
  const [department] = await db.select({ id: departments.id }).from(departments);
  return { departmentId: department!.id, menuId: menu!.id };
}

const madrid = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Madrid",
  hour: "2-digit",
  hourCycle: "h23",
});

const serviceAt = (departmentId: string, moment: Date) =>
  withTransaction(db, (tx) => resolveDepartmentService(tx, departmentId, moment));

describe("the hours a new venue starts with", () => {
  it.each(["00:00", "04:00", "05:50", "10:00", "12:00", "21:00"])(
    "is open 10:00 to 24:00 on every day of the week when the day starts at %s",
    async (dayCutover) => {
      const { departmentId, menuId } = await newVenue(dayCutover);
      const wrong: string[] = [];
      // A week, and the weekends the clocks go back (25 October) and forward (28 March).
      for (const [from, days] of [
        ["2026-07-05T22:00:00Z", 7],
        ["2026-10-24T22:00:00Z", 2],
        ["2027-03-27T23:00:00Z", 2],
      ] as const)
        await withTransaction(db, async (tx) => {
          for (let hour = 0; hour < days * 24; hour++)
            for (const minute of [0, 59]) {
              const moment = new Date(Date.parse(from) + (hour * 60 + minute) * 60_000);
              const open = Number(madrid.format(moment)) >= 10;
              const service = await resolveDepartmentService(tx, departmentId, moment);
              if (
                service.open !== open ||
                service.orderableMenuIds.join() !== (open ? menuId : "") ||
                service.periodName !== (open ? "Open" : null)
              )
                wrong.push(moment.toISOString());
            }
        });
      expect(wrong).toEqual([]);
    },
  );

  it.each([
    ["Tuesday into Wednesday", "2026-07-07", "2026-07-08"],
    ["Sunday into Monday", "2026-07-05", "2026-07-06"],
  ])("opens at 10:00 and closes at midnight, %s", async (_night, day, next) => {
    const { departmentId } = await newVenue("04:00");
    const read = async (date: string, time: string) => {
      const moment = new Date(`${date}T${time}+02:00`);
      const clock = await withTransaction(db, (tx) => readVenueClock(tx));
      return [(await serviceAt(departmentId, moment)).open, businessDayAt(clock, moment)];
    };
    expect(await read(day, "09:59:59")).toEqual([false, day]);
    expect(await read(day, "10:00:00")).toEqual([true, day]);
    expect(await read(day, "23:59:59")).toEqual([true, day]);
    expect(await read(next, "00:00:00")).toEqual([false, day]);
    expect(await read(next, "03:59:59")).toEqual([false, day]);
    expect(await read(next, "04:00:00")).toEqual([false, next]);
    expect(await read(next, "10:00:00")).toEqual([true, next]);
  });

  it("stores midnight as the Calendar saves it, so saving the hours unchanged changes nothing", async () => {
    const { departmentId } = await newVenue("04:00");
    const stored = () =>
      db
        .select()
        .from(openingHours)
        .where(eq(openingHours.departmentId, departmentId))
        .orderBy(openingHours.id);
    const before = await stored();
    expect(before).toHaveLength(28);
    expect(new Set(before.map((row) => `${row.startsAt} ${row.endsAt}`))).toEqual(
      new Set(["10:00:00 00:00:00"]),
    );
    const periodId = before[0]!.periodId!;
    await withTransaction(db, async (tx) => {
      const revision = await readBusinessDayScheduleRevision(tx);
      // `paintStretch` is what the Calendar runs before it saves a day.
      const evening = { periodId, startsAt: "23:45", endsAt: "00:00" };
      const day = [{ periodId, startsAt: "10:00", endsAt: "23:45" }];
      const painted = paintStretch(day, evening, "04:00", true);
      expect(painted).toEqual([{ periodId, startsAt: "10:00", endsAt: "00:00" }]);
      await replaceMenuWeek(
        tx,
        departmentId,
        [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, slots: painted })),
        new Date(),
        revision,
      );
      expect(await readBusinessDayScheduleRevision(tx)).toBe(revision);
    });
    const times = (rows: typeof before) =>
      rows.map((row) => [row.seasonId, row.weekday, row.startsAt, row.endsAt].join()).sort();
    expect(times(await stored())).toEqual(times(before));
  });

  it("includes bookings already due, nearby ones outside opening hours and the rest of the current service", async () => {
    const { departmentId } = await newVenue("04:00");
    const warned = async (now: string) => {
      const window = await withTransaction(db, (tx) =>
        seatBookingWindow(tx, departmentId, new Date(`${now}+02:00`)),
      );
      return (
        [
          ["2026-07-05", "09:45"],
          ["2026-07-05", "10:00"],
          ["2026-07-05", "21:00"],
          ["2026-07-05", "23:59"],
          ["2026-07-06", "00:00"],
          ["2026-07-06", "00:15"],
          ["2026-07-06", "10:00"],
        ] as const
      )
        .filter(([date, time]) => window!.includes(date, time))
        .map(([, time]) => time);
    };
    expect(await warned("2026-07-05T09:00:00")).toEqual(["09:45", "10:00"]);
    expect(await warned("2026-07-05T09:59:00")).toEqual(["09:45", "10:00"]);
    const today = ["09:45", "10:00", "21:00", "23:59"];
    expect(await warned("2026-07-05T10:00:00")).toEqual(today);
    expect(await warned("2026-07-05T23:59:00")).toEqual([...today, "00:00", "00:15"]);
    expect(await warned("2026-07-06T00:00:00")).toEqual([...today, "00:00", "00:15"]);
  });
});

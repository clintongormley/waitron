import { departments, readVenueClock, type Database } from "@waitron/db";
import {
  jsonFile,
  selectTimeRecordExport,
  type PersonalDataPart,
  type WaitronModule,
} from "@waitron/module";
import { businessDayAt } from "@waitron/shared";
import { eq } from "drizzle-orm";
import { readTipHistory, timeEntries, tipAssignments } from "@waitron/workforce";
import { groupBy } from "./group-by.js";
import { readDailyTips, tipTotals } from "./tip-shares.js";

export function tipsPersonalData(
  modules: readonly WaitronModule[],
  db: Database,
): PersonalDataPart[] {
  if (!modules.some((m) => m.name === "workforce")) return [];
  const exporter = selectTimeRecordExport(modules);
  return [
    {
      owner: "server",
      part: {
        files: ["tips.json"],
        prepare:
          async (_tx, { personId, at }) =>
          async () => {
            const labels = new Map(
              (
                await db.select({ id: departments.id, name: departments.name }).from(departments)
              ).map((d) => [d.id, d.name]),
            );
            const memberships: { department: string; from: string; endsBefore: string | null }[] =
              [];
            for (const [id, department] of labels) {
              for (const member of (await readTipHistory(db, id)).members)
                if (member.personId === personId)
                  memberships.push({ department, from: member.from, endsBefore: member.until });
            }
            const records = await db
              .select({ start: timeEntries.eventAt, changes: tipAssignments.changes })
              .from(tipAssignments)
              .innerJoin(timeEntries, eq(timeEntries.id, tipAssignments.entryId))
              .where(eq(timeEntries.personId, personId))
              .orderBy(timeEntries.eventAt);
            const clock = await readVenueClock(db);
            const assignments = records.flatMap(({ start, changes }) => {
              const day = businessDayAt(clock, new Date(start));
              const listed = memberships
                .filter((m) => m.from <= day && (!m.endsBefore || day < m.endsBefore))
                .map((m) => m.department);
              const rows = changes.map((change) => ({
                from: change.at ? new Date(change.at).toISOString() : start,
                departments: change.departments?.map((id) => labels.get(id)) ?? listed,
              }));
              if (changes[0]?.at !== 0 && listed.length)
                rows.unshift({ from: start, departments: listed });
              return rows;
            });
            const file = (shares: unknown[]) => [
              jsonFile("tips.json", { memberships, assignments, shares }),
            ];
            if (!memberships.length) return assignments.length ? file([]) : [];
            // A refund can reverse a share after the person left the list.
            const businessDay = memberships.map((m) => m.from).sort()[0]!;
            const rows = await readDailyTips(
              db,
              { ...clock, businessDay },
              (await exporter?.paidBreakPolicy?.(db)) ?? null,
              businessDayAt(clock, at),
            );
            const shares = [...groupBy(rows, (r) => r.businessDay)].flatMap(([day, daily]) =>
              tipTotals(daily)
                .filter((r) => r.personId === personId)
                .map((r) => ({
                  department: r.departmentId && labels.get(r.departmentId),
                  businessDay: day,
                  cents: r.cents,
                })),
            );
            return file(shares);
          },
      },
    },
  ];
}

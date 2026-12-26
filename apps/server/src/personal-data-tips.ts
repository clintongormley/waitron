import { departments, readVenueClock, type Database } from "@waitron/db";
import {
  jsonFile,
  selectTimeRecordExport,
  type PersonalDataPart,
  type WaitronModule,
} from "@waitron/module";
import { businessDayAt } from "@waitron/shared";
import { readTipHistory, readPersonalTipAssignments } from "@waitron/workforce";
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
            const clock = await readVenueClock(db);
            const assignments = (await readPersonalTipAssignments(db, clock, personId)).map(
              ({ from, departments }) => ({
                from,
                departments: departments.map((id) => labels.get(id)),
              }),
            );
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

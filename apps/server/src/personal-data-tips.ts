import { departments, readVenueClock, type Database } from "@waitron/db";
import {
  jsonFile,
  selectTimeRecordExport,
  type PersonalDataPart,
  type WaitronModule,
} from "@waitron/module";
import { businessDayAt } from "@waitron/shared";
import { readTipHistory } from "@waitron/workforce";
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
            const memberships = [];
            for (const [id, department] of labels) {
              for (const member of (await readTipHistory(db, id)).members)
                if (member.personId === personId)
                  memberships.push({ department, from: member.from, endsBefore: member.until });
            }
            if (!memberships.length) return [];
            const clock = await readVenueClock(db);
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
            return [jsonFile("tips.json", { memberships, shares })];
          },
      },
    },
  ];
}

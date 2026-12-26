import type { Transaction } from "@waitron/db";
import type { ModuleTimeRecordExport } from "@waitron/module";
import type { DailyCloseInput } from "@waitron/reporting";
import { centsToDecimal, decimal, divideDecimal, type OutputLanguage } from "@waitron/shared";
import { addDays } from "@waitron/venue-service";
import { hasClockIn } from "@waitron/workforce";
import { groupBy } from "./group-by.js";
import { tipSheetWords } from "./i18n/accountant-export-tips.js";
import { lastTipDay, readDailyTips, tipLabels, tipTotals } from "./tip-shares.js";
import { numeric, type Cell, type WorkbookSheet } from "./xlsx-workbook.js";

type Daily = Awaited<ReturnType<typeof readDailyTips>>;

export function monthlyTips(daily: Daily, from: string, to: string) {
  const periods = daily.map((row) => {
    const { businessDay, history, choice } = row;
    const month = businessDay.slice(0, 7) + "-01";
    const nextMonth = addDays(month, 31).slice(0, 7) + "-01";
    const changes = history?.rules.map((rule) => rule.from) ?? [];
    const first = [month, from, ...changes.filter((day) => day <= businessDay)].sort().at(-1)!;
    const next = [nextMonth, ...changes.filter((day) => day > businessDay)].sort()[0]!;
    const last = to < next ? to : addDays(next, -1);
    // A refund uses the original method inside the period when the money went back.
    return { ...row, first, last, method: choice?.method };
  });
  const groups = groupBy(periods, (row) =>
    JSON.stringify([row.departmentId, row.first, row.method]),
  );
  return [...groups.values()].flatMap((group) => {
    const { first, last, method } = group[0]!;
    return tipTotals(group).map((row) => ({ ...row, first, last, method }));
  });
}

export async function accountantTips(
  tx: Transaction,
  input: DailyCloseInput,
  to: string,
  exporter: ModuleTimeRecordExport | undefined,
  language: OutputLanguage,
): Promise<WorkbookSheet | undefined> {
  if (!(await hasClockIn(tx))) return;
  to = lastTipDay(input, to);
  const daily = await readDailyTips(tx, input, (await exporter?.paidBreakPolicy?.(tx)) ?? null, to);
  const totals = monthlyTips(daily, input.businessDay, to);
  if (!totals.length) return;
  const { names, labels, multipleDepartments } = await tipLabels(tx, totals);
  const many = multipleDepartments || new Set(totals.map((row) => row.departmentId)).size > 1;
  const w = tipSheetWords[language];
  const rows: Cell[][] = [
    [
      w.first,
      w.last,
      w.name,
      ...(many ? [w.department] : []),
      w.method,
      many ? w.departmentTime : w.time,
      w.amount,
    ],
  ];
  let sum = 0;
  for (const row of totals.sort(
    (a, b) =>
      Number(!a.personId) - Number(!b.personId) ||
      a.first.localeCompare(b.first) ||
      (names.get(a.personId ?? "") ?? "").localeCompare(names.get(b.personId ?? "") ?? "") ||
      (labels.get(a.departmentId ?? "") ?? "").localeCompare(
        labels.get(b.departmentId ?? "") ?? "",
      ),
  )) {
    sum += row.cents;
    rows.push([
      row.first,
      row.last,
      row.personId ? names.get(row.personId) : w.unshared,
      ...(many ? [row.departmentId && labels.get(row.departmentId)] : []),
      row.personId && row.method ? w[row.method] : null,
      row.minutes === null
        ? null
        : numeric(divideDecimal(decimal(String(row.minutes)), decimal("60"), 2)),
      numeric(centsToDecimal(row.cents)),
    ]);
  }
  rows.push([
    input.businessDay,
    to,
    { text: "Total", bold: true },
    ...(many ? [null] : []),
    null,
    null,
    { number: centsToDecimal(sum), bold: true },
  ]);
  return { name: w.title, rows };
}

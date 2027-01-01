import type { GivenMonth, HoursOwed } from "./hours-owed.js";
import type { SavedPayroll } from "./payroll-months.js";
import type { PersonMonth, PersonTotals, RunTotals } from "./hours-totals-types.js";
import { sum } from "./hours-year.js";

type Changes = NonNullable<RunTotals["payrollChanges"]>;

export function combineChanges(lines: Changes): Changes {
  return [...new Set(lines.map((line) => line.month))].sort().flatMap((month) =>
    [true, false].flatMap((partTime) => {
      const minutes = sum(lines, (row) =>
        row.month === month && !!row.partTime === partTime ? row.minutes : 0,
      );
      return minutes ? [{ month, minutes, ...(partTime && { partTime: true as const }) }] : [];
    }),
  );
}

export function payrollAdjustments(
  month: string,
  isClosed: (month: string) => boolean,
  earned: HoursOwed["paid"],
  given: GivenMonth[],
  carried: Changes,
) {
  const lines: Changes = [];
  for (const row of earned)
    if (row.month !== month && isClosed(row.month))
      lines.push({
        month: row.month,
        minutes: row.minutes,
        ...(!row.fullTime && { partTime: true }),
      });
  for (const row of given) {
    lines.push(
      { month: row.month, minutes: -row.extra.partTimeMinutes, partTime: true },
      { month: row.month, minutes: -row.extra.fullTimeMinutes },
    );
  }
  for (const row of carried) lines.push({ ...row, minutes: -row.minutes });
  return combineChanges(lines);
}

export function closedPayrollTotals(
  people: PersonTotals[],
  saved: SavedPayroll,
  personIds: readonly string[] | undefined,
  emptyMonth: (personId: string) => PersonMonth,
) {
  const selected = new Map(saved.people.map((row) => [row.personId, row]));
  return people
    .filter((person) => personIds || selected.has(person.personId))
    .map((person) => {
      const frozen = selected.get(person.personId);
      if (!frozen)
        return {
          ...person,
          hasContract: false,
          month: emptyMonth(person.personId),
        };
      for (const run of person.runs) {
        const original = frozen.runs.find((r) =>
          r.employmentIds.some((id) => run.employmentIds.includes(id)),
        );
        if (original) {
          run.payroll = original.payroll;
          run.payrollHolidayDays = original.payrollHolidayDays;
          if (original.payrollChanges) run.payrollChanges = original.payrollChanges;
        }
      }
      return {
        ...person,
        month: frozen.month,
        hasContract: frozen.hasContract,
      };
    });
}

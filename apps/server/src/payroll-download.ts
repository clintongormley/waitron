import { setImmediate as nextTurn } from "node:timers/promises";
import { readVenueClock } from "@waitron/db";
import { readDailyTips } from "./tip-shares.js";
import type { PersonAuthority } from "@waitron/identity";
import { recordActivity, type Transaction } from "@waitron/db";
import {
  centsToDecimal,
  AppError,
  businessDayAt,
  addDay,
  decimal,
  divideDecimal,
  formatAbsoluteDate,
  formatMonthTitle,
  outputLanguage,
  type OutputLanguage,
} from "@waitron/shared";
import {
  hasToSettle,
  resolvePayPeriod,
  readHoursHistory,
  readPaidBreakPolicy,
} from "@waitron/workforce";
import {
  canReadTotals,
  canReadTotalsTips,
  monthlyTotals,
  netContractMinutes,
  totalsNames,
  totalsTips,
  totalsRequest,
} from "./hours-totals-api.js";
import { tipSheetWords } from "./i18n/accountant-export-tips.js";
import { payrollWords } from "./i18n/payroll.js";
import { numeric, type Cell, type WorkbookSheet } from "./xlsx-workbook.js";

function hours(minutes: number | null): Cell {
  return minutes === null
    ? null
    : numeric(divideDecimal(decimal(String(minutes)), decimal("60"), 2));
}

type Totals = Omit<Awaited<ReturnType<typeof monthlyTotals>>, "monthClose">;

function payrollRows(
  data: Totals,
  language: OutputLanguage,
  forecast: boolean,
  accountant = false,
) {
  const { showTips, names, tips, saved } = data;
  const today = saved?.today ?? data.today;
  const w = payrollWords[language];
  const days = (value: number): Cell => ({ number: decimal(String(value)), places: 0 });
  function holidaysLeft({
    left,
    unknown,
    year,
  }: {
    left: number;
    unknown: number | null;
    year: number;
  }): Cell {
    if (unknown === null) return days(left);
    const note = w.unknown.replace("{year}", String(unknown));
    return unknown === year ? note : left + " · " + note;
  }
  const day = formatAbsoluteDate(today, language);
  const heading = [
    w.name,
    w.worked,
    w.contract,
    forecast ? w.forecast : w.difference,
    w.year,
    w.part,
    w.full,
    w.changes + " · " + w.part,
    w.changes + " · " + w.full,
    w.days,
    ...(accountant ? [w.balancesOn] : []),
    ...[w.owed, w.makeUp, w.left].map((label) => (accountant ? label : label + " · " + day)),
    w.night,
    w.public,
    ...(showTips ? [tipSheetWords[language].amount] : []),
  ];
  const rows: Cell[][] = [];
  const collator = new Intl.Collator(language);
  const people =
    saved?.people ??
    data.rows.map(({ personId, month, runs }) => ({
      personId,
      month,
      name: names.get(personId),
      tips: tips.get(personId),
      runs: runs
        .filter((run, i) => i === 0 || hasToSettle(run, today))
        .map((run) => ({
          ...run,
          balance: run.owed.totalMinutes,
          left: run.holidays.unknown === null ? run.holidays.left : null,
        })),
    }));
  const nameOf = (p: { name?: string | undefined; personId: string }) =>
    p.name ?? names.get(p.personId)!;
  for (const person of people.sort((a, b) => collator.compare(nameOf(a), nameOf(b)))) {
    const { month: figures, runs } = person;
    const name = nameOf(person);
    const [current, ...previous] = runs;
    for (const run of [current, ...previous]) {
      const first = run === current;
      const payroll = run?.payroll;
      const balance = run?.balance ?? 0;
      rows.push([
        !first && run?.ending
          ? name + " · " + w.ended + " " + formatAbsoluteDate(run.ending, language)
          : name,
        first ? hours(figures.workedMinutes) : null,
        first && figures.differenceMinutes !== null ? hours(netContractMinutes(figures)) : null,
        first ? hours(figures.differenceMinutes) : null,
        run ? hours(run.year.differenceMinutes) : null,
        payroll ? hours(payroll.extra.partTimeMinutes) : null,
        payroll ? hours(payroll.extra.fullTimeMinutes) : null,
        payroll ? hours(payroll.changes.partTimeMinutes) : null,
        payroll ? hours(payroll.changes.fullTimeMinutes) : null,
        run ? days(run.payrollHolidayDays) : null,
        ...(accountant ? [day] : []),
        balance > 0 ? hours(balance) : null,
        balance < 0 ? hours(-balance) : null,
        run && run.left !== null ? days(run.left) : null,
        first ? hours(figures.nightWorkedMinutes) : null,
        first ? hours(figures.publicHolidayWorkedMinutes) : null,
        ...(showTips && first ? [numeric(centsToDecimal(person.tips ?? 0))] : []),
      ]);
    }
  }
  return { heading, rows, day };
}

export async function payrollDownload(
  tx: Transaction,
  token: string,
  query: URLSearchParams,
  now: Date,
  locale: string,
) {
  const { authority, personId, month } = await totalsRequest(tx, token, query);
  const language = outputLanguage(locale);
  const w = payrollWords[language];
  if (month > businessDayAt(await readVenueClock(tx), now).slice(0, 7))
    throw new AppError("management.request_invalid", { field: "month" });
  const data = await monthlyTotals(tx, authority, month, now);
  const { heading, rows, day } = payrollRows(data, language, month === data.today.slice(0, 7));
  const title =
    formatMonthTitle(month, language) + (data.monthClose.closedAt ? "" : ", " + w.open + " " + day);
  const sheet: WorkbookSheet = { name: w.title, rows: [[title], heading, ...rows] };
  await recordActivity(tx, {
    kind: "payroll_export.downloaded",
    subjectId: "payroll-export",
    personId,
    data: { month },
  });
  return { month, sheet };
}

export async function accountantPayroll(
  tx: Transaction,
  authority: PersonAuthority,
  from: string,
  to: string,
  language: OutputLanguage,
  now: Date,
) {
  if (!canReadTotals(authority)) return;
  const clock = await readVenueClock(tx);
  const current = businessDayAt(clock, now).slice(0, 7);
  const last = to.slice(0, 7) < current ? to.slice(0, 7) : current;
  if (from.slice(0, 7) > last) return;
  const policy = await readPaidBreakPolicy(tx);
  const history = await readHoursHistory(tx, {
    month: last,
    fromMonth: from.slice(0, 7),
    now,
    policy,
  });
  const names = await totalsNames(tx, [...history.everybody]);
  const showTips = canReadTotalsTips(authority);
  const period = { frequency: "monthly", anchorDate: null } as const;
  const end = resolvePayPeriod(period, last + "-01").end;
  const daily = showTips
    ? await readDailyTips(
        tx,
        { ...clock, businessDay: history.firstMonth + "-01" },
        policy,
        addDay(end, -1),
      )
    : [];
  return async (): Promise<WorkbookSheet> => {
    const w = payrollWords[language];
    const rows: Cell[][] = [];
    for (
      let start = history.firstMonth + "-01";
      start < end;
      start = resolvePayPeriod(period, start).end
    ) {
      await nextTurn();
      const month = start.slice(0, 7);
      const tips = totalsTips(daily.filter((row) => row.businessDay.startsWith(month)));
      const part = payrollRows(
        {
          rows: history.totals(month),
          today: history.today,
          names,
          tips,
          showTips,
          saved: history.saved.get(month),
        },
        language,
        last === current,
        true,
      );
      if (!rows.length) rows.push([w.month, ...part.heading]);
      const title =
        formatMonthTitle(month, language) +
        (history.closedAt.has(month) ? "" : ", " + w.open + " " + part.day);
      for (const row of part.rows) rows.push([title, ...row]);
    }
    return { name: w.title, rows };
  };
}

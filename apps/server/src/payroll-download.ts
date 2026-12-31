import type { PersonAuthority } from "@waitron/identity";
import { recordActivity, type Transaction } from "@waitron/db";
import {
  centsToDecimal,
  decimal,
  divideDecimal,
  formatAbsoluteDate,
  formatMonthTitle,
  outputLanguage,
  type OutputLanguage,
} from "@waitron/shared";
import { hasToSettle, resolvePayPeriod } from "@waitron/workforce";
import {
  canReadTotals,
  monthlyTotals,
  netContractMinutes,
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

type Totals = Awaited<ReturnType<typeof monthlyTotals>>;

function payrollRows(data: Totals, language: OutputLanguage) {
  const { today, showTips, names, tips } = data;
  const w = payrollWords[language];
  const day = formatAbsoluteDate(today, language);
  const heading = [
    w.name,
    w.worked,
    w.contract,
    w.difference,
    w.year,
    w.part,
    w.full,
    w.changes + " · " + w.part,
    w.changes + " · " + w.full,
    w.days,
    w.owed + " · " + day,
    w.left + " · " + day,
    w.night,
    w.public,
    ...(showTips ? [tipSheetWords[language].amount] : []),
  ];
  const rows: Cell[][] = [];
  for (const { personId, month: figures, runs, hasContract } of data.rows) {
    const [current, ...previous] = runs;
    for (const run of [current, ...previous.filter((r) => hasToSettle(r, today))]) {
      const first = run === current;
      const payroll = run?.payroll;
      rows.push([
        names.get(personId),
        first ? hours(figures.workedMinutes) : null,
        first && hasContract ? hours(netContractMinutes(figures)) : null,
        first ? hours(figures.differenceMinutes) : null,
        run ? hours(run.year.differenceMinutes) : null,
        payroll ? hours(payroll.extra.partTimeMinutes) : null,
        payroll ? hours(payroll.extra.fullTimeMinutes) : null,
        payroll ? hours(payroll.changes.partTimeMinutes) : null,
        payroll ? hours(payroll.changes.fullTimeMinutes) : null,
        run ? numeric(String(run.payrollHolidayDays)) : null,
        run ? hours(run.owed.totalMinutes) : null,
        run && run.holidays.unknown === null ? numeric(String(run.holidays.left)) : null,
        first ? hours(figures.nightWorkedMinutes) : null,
        first ? hours(figures.publicHolidayWorkedMinutes) : null,
        ...(showTips && first ? [numeric(centsToDecimal(tips.get(personId) ?? 0))] : []),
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
  const data = await monthlyTotals(tx, authority, month, now);
  const { heading, rows, day } = payrollRows(data, language);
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
): Promise<WorkbookSheet | undefined> {
  if (!canReadTotals(authority)) return;
  const now = new Date();
  const w = payrollWords[language];
  const rows: Cell[][] = [];
  let start = from.slice(0, 7) + "-01";
  while (start <= to) {
    const month = start.slice(0, 7);
    const data = await monthlyTotals(tx, authority, month, now);
    const part = payrollRows(data, language);
    if (!rows.length) rows.push([w.month, ...part.heading]);
    const title = formatMonthTitle(month, language);
    for (const row of part.rows) rows.push([title, ...row]);
    if (month === to.slice(0, 7)) break;
    start = resolvePayPeriod({ frequency: "monthly", anchorDate: null }, start).end;
  }
  return { name: w.title, rows };
}

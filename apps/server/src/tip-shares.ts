import type { ModuleTimeRecordExport } from "@waitron/module";
import { and, eq, inArray, max } from "drizzle-orm";
import { groupBy } from "./group-by.js";
import { type BusinessDayClock, businessDayAt, cutoverForBusinessDay } from "@waitron/shared";
import { keptTipShares } from "./kept-tip-shares.js";
import { persons, departments, openingHours, type Transaction } from "@waitron/db";
import {
  dailyTipShares,
  tipServiceWeights,
  servedValues,
  tipMovements,
  type DailyCloseInput,
} from "@waitron/reporting";
import { addDays, rangeSpan, readDayPlan, resolveDepartmentsDays } from "@waitron/venue-service";
import {
  tipOpenings,
  readMissingTimes,
  hasClockIn,
  isFirstTipChoice,
  readTipHistory,
  tipChoiceOn,
  readTipMinutes,
  type PaidBreakPolicy,
} from "@waitron/workforce";

type DailyTips = {
  businessDay: string;
  departmentId: string | null;
  day: string | null;
  history: Awaited<ReturnType<typeof readTipHistory>> | undefined;
  choice: ReturnType<typeof tipChoiceOn>;
  minutes: Map<string, number>;
  shares: Map<string | null, number>;
};

async function dateMovements(
  tx: Transaction,
  input: DailyCloseInput,
  movements: Awaited<ReturnType<typeof tipMovements>>,
) {
  const refundedOrders = movements.flatMap((m) => (m.refundId && m.orderId ? [m.orderId] : []));
  const kept = await keptTipShares(tx, [...new Set(refundedOrders)]);
  return movements.flatMap((m) => {
    const businessDay = businessDayAt(input, new Date(m.paidAt ?? m.movedAt));
    if (!m.refundId) return [{ ...m, day: businessDay }];
    let remaining = m.tip;
    const parts = [];
    for (const share of kept) {
      let returnedBefore = 0;
      for (const { refund, amount } of share.reversals) {
        if (refund.id !== m.refundId) {
          returnedBefore += amount;
          continue;
        }
        parts.push({
          ...m,
          returnedBefore,
          tip: -amount,
          day: businessDayAt(input, new Date(share.keptAt)),
        });
        remaining += amount;
        break;
      }
    }
    if (remaining)
      parts.push({
        ...m,
        tip: remaining,
        day: m.paidAt ? businessDayAt(input, new Date(m.paidAt)) : null,
      });
    return parts;
  });
}

export function lastTipDay(input: DailyCloseInput, to: string) {
  const today = businessDayAt(input, new Date());
  return to < today ? to : addDays(today, -1);
}

async function currentOpenings(
  tx: Transaction,
  input: BusinessDayClock,
  ids: string[],
  dates: string[],
) {
  const configured = await tx
    .selectDistinct({ id: openingHours.departmentId, special: openingHours.specialDayDateId })
    .from(openingHours)
    .where(inArray(openingHours.departmentId, ids));
  const plan = await readDayPlan(tx, dates);
  const service = await resolveDepartmentsDays(
    tx,
    [...new Set(configured.map((r) => r.id!))],
    dates,
    input,
    plan,
  );
  return ids.map((departmentId) => ({
    departmentId,
    openings: new Map(
      [...(service.get(departmentId) ?? [])]
        .filter(([day]) =>
          configured.some(
            (row) =>
              row.id === departmentId &&
              (!row.special || row.special === plan.special.get(day)?.dateId),
          ),
        )
        .map(([day, { ranges }]) => [
          day,
          ranges.map((range) => rangeSpan(range, cutoverForBusinessDay(input, day))),
        ]),
    ),
  }));
}

export async function saveTipOpenings(
  tx: Transaction,
  clock: BusinessDayClock,
  businessDay: string,
) {
  const ids = await tx
    .select({ id: departments.id })
    .from(departments)
    .where(eq(departments.active, true));
  if (!ids.length) return;
  const previous = await tx
    .select({ id: tipOpenings.departmentId, day: max(tipOpenings.businessDay) })
    .from(tipOpenings)
    .groupBy(tipOpenings.departmentId);
  const last = new Map(previous.map(({ id, day }) => [id, day]));
  const dates = [businessDay];
  const latest = previous
    .map((row) => row.day)
    .sort()
    .at(-1);
  if (latest)
    for (let day = addDays(latest, 1); day < businessDay; day = addDays(day, 1)) dates.push(day);
  const rows = await currentOpenings(
    tx,
    clock,
    ids.map((d) => d.id),
    dates,
  );
  for (const date of dates) {
    const due = rows.filter((row) => date === businessDay || last.has(row.departmentId));
    if (!due.length) continue;
    await tx
      .insert(tipOpenings)
      .values(
        due.map(({ departmentId, openings }) => ({
          departmentId,
          businessDay: date,
          ranges: openings.get(date) ?? null,
        })),
      )
      .onConflictDoNothing();
  }
}

export async function readDailyTips(
  tx: Transaction,
  input: DailyCloseInput,
  policy: PaidBreakPolicy | null,
  to = input.businessDay,
): Promise<DailyTips[]> {
  to = lastTipDay(input, to);
  if (input.businessDay > to) return [];
  const movements = await tipMovements(tx, input, to);
  if (!movements.length) return [];
  const active = await tx
    .select({ id: departments.id })
    .from(departments)
    .where(eq(departments.active, true))
    .limit(2);
  const sole = active.length === 1 ? active[0]!.id : null;
  const histories = new Map<string, Awaited<ReturnType<typeof readTipHistory>>>();
  const rows = [];
  const dated = await dateMovements(tx, input, movements);
  const returned = new Map<string, number>();
  // The return belongs to the report range, but its weights come from the original day.
  let start = input.businessDay;
  for (const { day } of dated) if (day && day < start) start = day;
  const ids = [...new Set(dated.flatMap((m) => m.departmentId ?? sole ?? []))];
  const dates = [...new Set(dated.flatMap((m) => m.day ?? []))];
  const service = await currentOpenings(tx, input, ids, dates);
  const saved = await tx
    .select()
    .from(tipOpenings)
    .where(and(inArray(tipOpenings.departmentId, ids), inArray(tipOpenings.businessDay, dates)));
  for (const { departmentId, businessDay, ranges } of saved) {
    const { openings } = service.find((row) => row.departmentId === departmentId)!;
    if (ranges === null) openings.delete(businessDay);
    else openings.set(businessDay, ranges);
  }
  const hours = await readTipMinutes(tx, { start, end: addDays(to, 1) }, input, policy, service);
  for (const [businessDay, daily] of groupBy(
    dated.sort((a, b) => a.movedAt.localeCompare(b.movedAt)),
    (m) => businessDayAt(input, new Date(m.movedAt)),
  )) {
    for (const [day, group] of groupBy(daily, (m) => m.day)) {
      const original = { ...input, businessDay: day ?? businessDay };
      for (const [departmentId, bills] of groupBy(group, (m) => m.departmentId ?? sole)) {
        const minutes =
          (day && departmentId && hours.get(departmentId)?.get(day)) || new Map<string, number>();
        let choice = null;
        if (departmentId && day) {
          const history = histories.get(departmentId) ?? (await readTipHistory(tx, departmentId));
          histories.set(departmentId, history);
          choice = tipChoiceOn(history, day);
        }

        const credits =
          choice?.method === "own"
            ? await servedValues(tx, original, departmentId)
            : new Map<string, Map<string | null, number>>();
        if (sole && choice?.method === "own")
          for (const [id, lines] of await servedValues(tx, original, null)) credits.set(id, lines);
        const shares = dailyTipShares(
          choice,
          minutes,
          credits,
          bills.filter((b) => !b.refundId),
        );
        const refunds = bills.filter((b) => b.refundId);
        const pooled = (bill: (typeof bills)[number]) =>
          choice?.method !== "own" || !tipServiceWeights(choice.personIds, credits, bill).size;
        const poolReturns = refunds.filter(pooled);
        if (poolReturns.length && choice && day) {
          // One pool per day left; each arrival was rounded once, so a cent per arrival can stay wrong.
          const key = JSON.stringify([day, departmentId]);
          let prior = returned.get(key);
          if (prior === undefined) {
            prior = 0;
            if (day < input.businessDay) {
              const earlier = await tipMovements(
                tx,
                original,
                addDays(input.businessDay, -1),
                original,
              );
              for (const part of await dateMovements(tx, input, earlier))
                if (
                  part.day === day &&
                  (part.departmentId ?? sole) === departmentId &&
                  pooled(part)
                )
                  prior -= part.tip;
            }
          }
          for (const bill of poolReturns) {
            bill.returnedBefore = prior;
            prior -= bill.tip;
          }
          returned.set(key, prior);
        }
        for (const bill of refunds) {
          const split = (tip: number) =>
            dailyTipShares(choice, minutes, credits, [{ ...bill, tip }]);
          const before = split(bill.returnedBefore);
          for (const [id, cents] of split(bill.returnedBefore - bill.tip))
            shares.set(id, (shares.get(id) ?? 0) + (before.get(id) ?? 0) - cents);
        }
        rows.push({
          businessDay,
          departmentId,
          choice,
          history: departmentId ? histories.get(departmentId) : undefined,
          day,
          minutes,
          shares,
        });
      }
    }
  }
  return rows;
}

export function tipTotals(rows: readonly DailyTips[]) {
  return [...groupBy(rows, (row) => row.departmentId)].flatMap(([departmentId, group]) => {
    const people = new Map<string | null, { cents: number; minutes: number | null }>();
    for (const row of group) {
      for (const [personId, cents] of row.shares) {
        const total = people.get(personId) ?? { cents: 0, minutes: null };
        total.cents += cents;
        if (personId !== null && row.choice?.method !== "own") {
          // A return uses the original shift's weights, but adds no hours to the return day.
          total.minutes =
            (total.minutes ?? 0) +
            (row.day === row.businessDay ? (row.minutes.get(personId) ?? 0) : 0);
        }
        people.set(personId, total);
      }
    }
    return [...people].map(([personId, total]) => ({ departmentId, personId, ...total }));
  });
}

export async function namedTipShares(
  tx: Transaction,
  input: DailyCloseInput,
  exporter: ModuleTimeRecordExport | undefined,
  to = input.businessDay,
  canViewHours = false,
) {
  if (!(await hasClockIn(tx))) return undefined;
  const requested = to;
  to = lastTipDay(input, to);
  if (input.businessDay > to) {
    if (
      input.businessDay === requested &&
      input.businessDay === addDays(to, 1) &&
      (await tipMovements(tx, input)).length
    )
      return "running" as const;
    return undefined;
  }
  const daily = await readDailyTips(tx, input, (await exporter?.paidBreakPolicy?.(tx)) ?? null, to);
  const totals = tipTotals(daily);
  if (!totals.length) return undefined;
  const { names, labels, multipleDepartments } = await tipLabels(tx, totals);
  const unchosen = new Map<string, NonNullable<DailyTips["history"]>>();
  for (const { departmentId, choice, history, day } of daily)
    if (departmentId && day && !choice && history) unchosen.set(departmentId, history);
  const { count, first } = await readMissingTimes(tx, {
    start: input.businessDay,
    end: addDays(to, 1),
  });
  return {
    ...(to < requested && { counted: { from: input.businessDay, to } }),
    missingTimes: count,
    ...(canViewHours && first && { firstMissing: first }),
    multipleDepartments,
    unchosen: [...unchosen].map(([id, history]) => ({
      department: labels.get(id)!,
      from: history.rules.map((rule) => rule.from).sort()[0] ?? null,
      editable: isFirstTipChoice(history),
    })),
    rows: totals.map((row) => ({
      ...row,
      name: row.personId && names.get(row.personId),
      department: row.departmentId && labels.get(row.departmentId),
    })),
  };
}

export async function tipLabels(tx: Transaction, totals: { personId: string | null }[]) {
  const ids = totals.flatMap((row) => (row.personId ? [row.personId] : []));
  const names = new Map(
    (
      await tx
        .select({ id: persons.id, name: persons.displayName })
        .from(persons)
        .where(inArray(persons.id, ids))
    ).map((p) => [p.id, p.name]),
  );
  const allDepartments = await tx
    .select({ id: departments.id, name: departments.name, active: departments.active })
    .from(departments);
  const labels = new Map(allDepartments.map((d) => [d.id, d.name]));
  return { names, labels, multipleDepartments: allDepartments.filter((d) => d.active).length > 1 };
}

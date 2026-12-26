import { groupBy } from "./group-by.js";
import { businessDayAt } from "@waitron/shared";
import { keptTipShares } from "./kept-tip-shares.js";
import { departments, type Transaction } from "@waitron/db";
import {
  dailyTipShares,
  servedValues,
  tipMovements,
  type DailyCloseInput,
} from "@waitron/reporting";
import { addDays } from "@waitron/venue-service";
import {
  readTipHistory,
  tipChoiceOn,
  readTipMinutes,
  type PaidBreakPolicy,
} from "@waitron/workforce";

type DailyTips = {
  departmentId: string | null;
  day: string | null;
  choice: ReturnType<typeof tipChoiceOn>;
  minutes: Map<string, number>;
  shares: Map<string | null, number>;
};

export async function readDailyTips(
  tx: Transaction,
  input: DailyCloseInput,
  policy: PaidBreakPolicy | null,
): Promise<DailyTips[]> {
  const movements = await tipMovements(tx, input);
  if (!movements.length) return [];
  const all = await tx.select({ id: departments.id }).from(departments).limit(2);
  const sole = all.length === 1 ? all[0]!.id : null;
  const rows = [];
  const refundedOrders = movements.flatMap((m) => (m.refundId && m.orderId ? [m.orderId] : []));
  const kept = await keptTipShares(tx, [...new Set(refundedOrders)]);
  const dated = movements.flatMap((m) => {
    if (!m.refundId) return [{ ...m, day: input.businessDay }];
    let remaining = m.tip;
    const parts = [];
    for (const share of kept)
      for (const { refund, amount } of share.reversals) {
        if (refund.id !== m.refundId) continue;
        parts.push({ ...m, tip: -amount, day: businessDayAt(input, new Date(share.keptAt)) });
        remaining += amount;
      }
    if (remaining)
      parts.push({
        ...m,
        tip: remaining,
        day: m.paidAt ? businessDayAt(input, new Date(m.paidAt)) : null,
      });
    return parts;
  });
  for (const [day, group] of groupBy(dated, (m) => m.day)) {
    const original = { ...input, businessDay: day ?? input.businessDay };
    const minutes = day
      ? ((await readTipMinutes(tx, { start: day, end: addDays(day, 1) }, input, policy)).get(day) ??
        new Map<string, number>())
      : new Map<string, number>();
    for (const [departmentId, bills] of groupBy(group, (m) => m.departmentId ?? sole)) {
      const choice =
        departmentId && day ? tipChoiceOn(await readTipHistory(tx, departmentId), day) : null;

      const credits =
        choice?.method === "own"
          ? await servedValues(tx, original, departmentId)
          : new Map<string, Map<string | null, number>>();
      if (sole && choice?.method === "own")
        for (const [id, lines] of await servedValues(tx, original, null)) credits.set(id, lines);
      rows.push({
        departmentId,
        choice,
        day,
        minutes,
        shares: dailyTipShares(choice, minutes, credits, bills),
      });
    }
  }
  return rows;
}

import { AppError } from "@waitron/shared";
import { isRecordDate } from "./record-dates.js";

type Rule = { from: string; method: "hours" | "equal" | "own" };
type Member = { personId: string; from: string; until: string | null };
export type TipHistory = { rules: readonly Rule[]; members: readonly Member[] };
export type TipChoice = Rule & { personIds: readonly string[] };

export function tipChoiceOn(history: TipHistory, day: string): TipChoice | null {
  const rule = history.rules
    .filter((r) => r.from <= day)
    .sort((a, b) => b.from.localeCompare(a.from))[0];
  if (!rule) return null;
  let from = rule.from;
  const personIds: string[] = [];
  for (const member of history.members) {
    if (member.from > day) continue;
    const ended = member.until !== null && member.until <= day;
    const change = ended ? member.until : member.from;
    if (change && change > from) from = change;
    if (!ended) personIds.push(member.personId);
  }
  return { method: rule.method, from, personIds: personIds.sort() };
}

export function isFirstTipChoice({ rules, members }: TipHistory): boolean {
  return (
    rules.length === 1 && members.every((row) => row.from === rules[0]!.from && row.until === null)
  );
}

export function changeTipChoice(
  history: TipHistory,
  today: string,
  choice: TipChoice,
  activeIds: readonly string[],
): TipHistory {
  const { from, method, personIds } = choice;
  if (!isRecordDate(from) || from > today)
    throw new AppError("management.request_invalid", { field: "from" });
  const active = new Set(activeIds);
  if (!personIds.length || personIds.some((id) => !active.has(id)))
    throw new AppError("management.request_invalid", { field: "personIds" });
  const current = tipChoiceOn(history, today);
  if (current && from < current.from && isFirstTipChoice(history)) {
    return {
      rules: [{ from, method }],
      members: personIds.map((personId) => ({ personId, from, until: null })),
    };
  }
  const rules =
    method === current?.method
      ? history.rules
      : [...history.rules.filter((r) => r.from < from), { from, method }];
  const before = new Set(current?.personIds.filter((id) => active.has(id)));
  const after = new Set(personIds);
  if (
    current?.method === method &&
    current.from !== from &&
    before.size === after.size &&
    personIds.every((id) => before.has(id))
  ) {
    if (!isFirstTipChoice(history))
      throw new AppError("management.request_invalid", { field: "from" });
    return { rules: [{ from, method }], members: history.members.map((row) => ({ ...row, from })) };
  }
  const members: Member[] = [];
  const joining = new Set(personIds.filter((id) => !before.has(id)));
  for (const row of history.members) {
    if (before.has(row.personId) === after.has(row.personId) || (row.until && row.until < from)) {
      members.push(row);
    } else if (row.from < from && joining.delete(row.personId)) {
      members.push({ ...row, until: null });
    } else if (row.from < from) {
      members.push({ ...row, until: from });
    }
  }
  for (const personId of joining) {
    members.push({ personId, from, until: null });
  }
  return { rules, members };
}

export function endTipMembership(history: TipHistory, today: string, personId: string): TipHistory {
  const members = history.members.flatMap((row) => {
    if (row.personId !== personId || row.until !== null) return [row];
    return row.from >= today ? [] : [{ ...row, until: today }];
  });
  return { rules: history.rules, members };
}

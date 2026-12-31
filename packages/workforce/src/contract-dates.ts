import type { WorkRulesData } from "./work-rules.js";
type ContractDates = Pick<WorkRulesData["contracts"][number], "personId" | "startDate" | "endDate">;
export function contractDates(
  { personId, shiftId, businessDay }: { personId: string; shiftId: string; businessDay: string },
  contracts: readonly ContractDates[],
) {
  let startsOn: string | undefined, endedOn: string | undefined;
  for (const { personId: id, startDate, endDate } of contracts) {
    if (id !== personId) continue;
    if (startDate > businessDay) {
      if (!startsOn || startDate < startsOn) startsOn = startDate;
    } else if (!endDate || endDate >= businessDay) return [];
    else if (!endedOn || endDate > endedOn) endedOn = endDate;
  }
  const warning = {
    kind: "outside_contract",
    personId,
    shiftId,
    businessDay,
    source: { kind: "contract" },
  } as const;
  if (endedOn) return [{ ...warning, endedOn }];
  return startsOn ? [{ ...warning, startsOn }] : [];
}

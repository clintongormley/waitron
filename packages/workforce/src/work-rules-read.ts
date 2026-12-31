import { personLimits } from "./schema/person-limits.js";
import type { Database, Transaction } from "@waitron/db";
import { asc, eq, inArray } from "drizzle-orm";
import { readBreakRule } from "./pay-periods.js";
import { employments, employmentTerms, ruleProfiles, ruleProfileVersions } from "./schema/index.js";
import type { WorkRulesData } from "./work-rules.js";

export { readCountryWork } from "./pay-periods.js";

export async function readWorkRules(
  tx: Database | Transaction,
  input: { personIds?: readonly string[]; includeLimits?: boolean } = {},
): Promise<WorkRulesData> {
  const profiles = new Map<string, WorkRulesData["profiles"][number]>();
  const versions = await tx
    .select({
      id: ruleProfiles.id,
      name: ruleProfiles.name,
      version: { startsOn: ruleProfileVersions.startsOn, figures: ruleProfileVersions.figures },
    })
    .from(ruleProfiles)
    .leftJoin(ruleProfileVersions, eq(ruleProfileVersions.profileId, ruleProfiles.id))
    .orderBy(asc(ruleProfiles.id), asc(ruleProfileVersions.startsOn));
  for (const { id, name, version } of versions) {
    const profile = profiles.get(id) ?? { id, name, versions: [] };
    if (version) profile.versions.push(version);
    profiles.set(id, profile);
  }

  const contracts = new Map<string, WorkRulesData["contracts"][number]>();
  const rows = await tx
    .select({
      personId: employments.personId,
      employmentId: employments.id,
      startDate: employments.startDate,
      endDate: employments.endDate,
      terms: {
        id: employmentTerms.id,
        startsOn: employmentTerms.startsOn,
        fullTime: employmentTerms.fullTime,
        minutesPerWeek: employmentTerms.minutesPerWeek,
        profileId: employmentTerms.profileId,
        differences: employmentTerms.differences,
      },
    })
    .from(employments)
    .leftJoin(employmentTerms, eq(employmentTerms.employmentId, employments.id))
    .where(input.personIds && inArray(employments.personId, [...input.personIds]))
    .orderBy(asc(employments.startDate), asc(employmentTerms.startsOn));
  for (const { terms, ...row } of rows) {
    const contract = contracts.get(row.employmentId) ?? { ...row, terms: [] };
    if (terms) contract.terms.push(terms);
    contracts.set(row.employmentId, contract);
  }
  return {
    limits: input.includeLimits === false ? [] : await readLimitRows(tx, input.personIds),
    profiles: [...profiles.values()],
    contracts: [...contracts.values()],
    breakRule: await readBreakRule(tx),
  };
}

export const limitColumns = {
  id: personLimits.id,
  personId: personLimits.personId,
  kind: personLimits.kind,
  weekdays: personLimits.weekdays,
  startsAt: personLimits.startsAt,
  endsAt: personLimits.endsAt,
  fromDate: personLimits.fromDate,
  untilDate: personLimits.untilDate,
};

export function readLimitRows(tx: Database | Transaction, personIds?: readonly string[]) {
  return tx
    .select(limitColumns)
    .from(personLimits)
    .where(personIds && inArray(personLimits.personId, [...personIds]))
    .orderBy(asc(personLimits.createdAt), asc(personLimits.id));
}

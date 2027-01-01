import { limitColumns, readLimitRows, readWorkRules } from "./work-rules-read.js";
import { isDeepStrictEqual } from "node:util";
import { nowIso, readVenueClock, type Transaction } from "@waitron/db";
import { asc, eq, inArray, ne, sql } from "drizzle-orm";
import { persons } from "@waitron/identity";
import { addDay, AppError, businessDayAt, cutoverForBusinessDay } from "@waitron/shared";
import { refuseOverlaps } from "./contract-overlaps.js";
import type { BeforeWaitron, ContractDraft, DraftTerms } from "./contract-draft.js";
import { inForce, nextAfter } from "./dated-changes.js";
import "./errors.js";
import { defaultCountFrom } from "./hours-totals.js";
import { yearParts } from "./hours-totals-year.js";
import { latest, earlierFigures, runsOf } from "./contract-hours.js";
import { holidayYear } from "./hours-year.js";
import { readFirstClockIns, readFirstEffectiveClockInDate } from "./record-reads.js";
import { balanceCorrections, beforeWaitron } from "./schema/hours-owed.js";
import { readClosures } from "./pay-period-reads.js";
import {
  type ContractPay,
  readContractPay,
  readSocialSecurity,
  savedPay,
  payColumns,
} from "./contract-pay.js";
import { readCountryWork, readWorkDefaults } from "./pay-periods.js";
import { invalidLimit, parseLimit, type LimitValues, type PersonLimit } from "./person-limits.js";
import { isRecordDate } from "./record-dates.js";
import { readProfileVersions, venueToday } from "./rule-profiles.js";
import { employments } from "./schema/employments.js";
import { personLimits } from "./schema/person-limits.js";
import { contractRevisions, employmentTerms } from "./schema/work-rules.js";
import { SHOWN_RULES } from "./shown-rules.js";
import { parseRuleDifferences, type RuleDifferences } from "./work-rules.js";

export type { ContractDraft } from "./contract-draft.js";
type StoredContract = Omit<ContractDraft, "terms"> & {
  id: string;
  terms: (DraftTerms & { id: string })[];
};

function invalid(field: string): never {
  throw new AppError("contract.invalid", { field });
}

/** The contracts of these people, earliest first, by person. */
async function readStored(tx: Transaction, personIds: string[], withPay: boolean) {
  const pay = withPay ? await readContractPay(tx, { personIds }) : undefined;
  const contracts = await tx
    .select()
    .from(employments)
    .where(inArray(employments.personId, personIds))
    .orderBy(asc(employments.startDate), asc(employments.id));
  const rows = await tx
    .select({
      terms: {
        id: employmentTerms.id,
        employmentId: employmentTerms.employmentId,
        startsOn: employmentTerms.startsOn,
        fullTime: employmentTerms.fullTime,
        minutesPerWeek: employmentTerms.minutesPerWeek,
        profileId: employmentTerms.profileId,
        differences: employmentTerms.differences,
      },
    })
    .from(employmentTerms)
    .innerJoin(employments, eq(employmentTerms.employmentId, employments.id))
    .where(inArray(employments.personId, personIds))
    .orderBy(asc(employmentTerms.startsOn));
  const termsOf = new Map<string, StoredContract["terms"]>(contracts.map(({ id }) => [id, []]));
  for (const { terms } of rows)
    termsOf.get(terms.employmentId)!.push({
      id: terms.id,
      ...(pay && { pay: pay.get(terms.id) ?? null }),
      startsOn: terms.startsOn,
      fullTime: terms.fullTime,
      minutesPerWeek: terms.minutesPerWeek,
      profileId: terms.profileId,
      differences: terms.differences,
    });
  const byPerson = new Map<string, StoredContract[]>(personIds.map((id) => [id, []]));
  for (const { id, personId, startDate, endDate } of contracts)
    byPerson.get(personId)!.push({ id, startDate, endDate, terms: termsOf.get(id)! });
  return byPerson;
}

/** Every limit of these people, those over too. */
async function readLimits(tx: Transaction, personIds: string[]) {
  const rows = await readLimitRows(tx, personIds);
  const byPerson = new Map<string, PersonLimit[]>(personIds.map((id) => [id, []]));
  for (const row of rows) byPerson.get(row.personId)!.push(row);
  return byPerson;
}

const person = { personId: persons.id, name: persons.displayName, status: persons.status };

export async function readContracts(tx: Transaction, withPay = false) {
  const people = await tx
    .select(person)
    .from(persons)
    .where(ne(persons.status, "suspended"))
    .orderBy(asc(persons.displayName), asc(persons.id));
  const personIds = people.map(({ personId }) => personId);
  const contracts = await readStored(tx, personIds, withPay);
  const limits = await readLimits(tx, personIds);
  return {
    today: await venueToday(tx),
    countryCode: (await readWorkDefaults(tx)).countryCode,
    ...(withPay && { socialSecurityBasisPoints: await readSocialSecurity(tx) }),
    people: people.map((row) => ({
      ...row,
      contracts: contracts.get(row.personId)!,
      limits: limits.get(row.personId)!,
    })),
    profiles: (await readProfileVersions(tx)).map(({ id, name }) => ({ id, name })),
  };
}

async function requirePerson(tx: Transaction, personId: string, withPay = false) {
  const [found] = await tx.select(person).from(persons).where(eq(persons.id, personId));
  if (!found) throw new AppError("person.not_found", { personId });
  const [saved] = await tx
    .select({ revision: contractRevisions.revision })
    .from(contractRevisions)
    .where(eq(contractRevisions.personId, personId));
  const contracts = (await readStored(tx, [personId], withPay)).get(personId)!;
  const limits = (await readLimits(tx, [personId])).get(personId)!;
  const runs = runsOf(contracts);
  const runById = new Map(runs.flatMap((run) => run.contracts.map(({ id }) => [id, run] as const)));
  const rows = await tx
    .select()
    .from(beforeWaitron)
    .where(inArray(beforeWaitron.employmentId, [...runById.keys()]))
    .orderBy(asc(beforeWaitron.createdAt), sql`rowid`);
  for (const { employmentId, countFrom, workedMinutes, holidayDays, owedMinutes, owedBy } of rows)
    for (const contract of runById.get(employmentId)!.contracts)
      contract.beforeWaitron = { countFrom, workedMinutes, holidayDays, owedMinutes, owedBy };
  return { person: found, revision: saved?.revision ?? 0, contracts, limits, rows, runs };
}

export async function readPersonContracts(tx: Transaction, personId: string, withPay = false) {
  const clock = await readVenueClock(tx);
  const today = businessDayAt(clock, new Date());
  const { countryCode, work } = await readWorkDefaults(tx);
  const { rows, runs, ...detail } = await requirePerson(tx, personId, withPay);
  const firstClockIns = await readFirstClockIns(tx, personId);
  const corrections = await tx
    .select({
      employmentId: balanceCorrections.employmentId,
      holidayYear: balanceCorrections.holidayYear,
      at: balanceCorrections.createdAt,
    })
    .from(balanceCorrections)
    .where(
      inArray(
        balanceCorrections.employmentId,
        detail.contracts.map((row) => row.id),
      ),
    );
  const correctedHolidayYears: Record<string, number[]> = {};
  for (const run of runs) {
    const ids = new Set(run.contracts.map((row) => row.id));
    const saved = rows
      .filter((row) => ids.has(row.employmentId))
      .map((row) => ({ ...row, at: row.createdAt }));
    const { isReplaced } = earlierFigures(run.startsOn, firstClockIns, today, saved);
    const years = new Set(
      corrections.flatMap((row) =>
        ids.has(row.employmentId) && row.holidayYear !== null && !isReplaced(row)
          ? [row.holidayYear]
          : [],
      ),
    );
    for (const id of ids) correctedHolidayYears[id] = [...years];
  }
  return {
    today,
    countryCode,
    dayCutover: cutoverForBusinessDay(clock, today),
    ...(withPay && {
      country: work,
      socialSecurityBasisPoints: await readSocialSecurity(tx),
    }),
    ...detail,
    firstClockIns,
    correctedHolidayYears,
    profiles: await readProfileVersions(tx),
  };
}

function record(value: unknown, field: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) invalid(field);
  return value as Record<string, unknown>;
}

/** The stored row an id names, or `undefined` for a new one. Each row may be named once. */
function claim<T extends { id: string }>(
  id: unknown,
  unclaimed: Map<string, T>,
  refuse: (field: string) => never = invalid,
): T | undefined {
  if (id === null) return undefined;
  const row = typeof id === "string" ? unclaimed.get(id) : undefined;
  if (!row) refuse("id");
  unclaimed.delete(row.id);
  return row;
}

const byId = <T extends { id: string }>(rows: readonly T[]) =>
  new Map(rows.map((row) => [row.id, row]));

const personalRules = new Set<string>([...SHOWN_RULES, "allowanceEnabled"]);
const pick = (differences: RuleDifferences, personal: boolean): RuleDifferences =>
  Object.fromEntries(
    Object.entries(differences).filter(([key]) => personalRules.has(key) === personal),
  );

function parseTerms(
  input: unknown,
  contract: Omit<ContractDraft, "terms">,
  stored: StoredContract["terms"],
  profileIds: ReadonlySet<unknown>,
  canManagePay: boolean,
): DraftTerms[] {
  if (!Array.isArray(input) || !input.length) invalid("terms");
  const unclaimed = byId(stored);
  const confirmed: ContractPay[] = [];
  let precedingPay: ContractPay | null = null;
  let previous = "";
  return input.map((item: unknown, i) => {
    const fields = record(item, "terms");
    const { id, startsOn, fullTime, minutesPerWeek, profileId, differences } = fields;
    const existing = claim(id, unclaimed);
    if (!isRecordDate(startsOn) || startsOn <= previous) invalid("startsOn");
    // Only the first terms move, with the contract's own start.
    if (i === 0 ? startsOn !== contract.startDate : existing && existing.startsOn !== startsOn)
      invalid("startsOn");
    if (contract.endDate !== null && startsOn > contract.endDate) invalid("startsOn");
    previous = startsOn;
    if (typeof fullTime !== "boolean") invalid("fullTime");
    if (
      typeof minutesPerWeek !== "number" ||
      !Number.isInteger(minutesPerWeek) ||
      minutesPerWeek < 0 ||
      minutesPerWeek > 10_080
    )
      invalid("minutesPerWeek");
    if (profileId !== null && !profileIds.has(profileId)) invalid("profileId");
    const source = existing ?? inForce(stored, startsOn) ?? stored[0];
    const replaces = source?.startsOn === startsOn && unclaimed.has(source.id);
    const newDay = !existing && i > 0 && !replaces;
    const pay = savedPay(
      fields,
      canManagePay,
      newDay && canManagePay ? precedingPay : (source?.pay ?? null),
      source?.minutesPerWeek !== minutesPerWeek,
    );
    if (fields.keepPay === true && pay) confirmed.push({ ...pay, toCheck: false });
    if (
      pay?.toCheck &&
      confirmed.some((value) => isDeepStrictEqual(value, { ...pay, toCheck: false }))
    )
      pay.toCheck = false;
    precedingPay = pay;
    return {
      id: existing?.id ?? null,
      startsOn,
      pay,
      fullTime,
      minutesPerWeek,
      profileId: profileId as string | null,
      differences: {
        ...pick(source?.differences ?? {}, false),
        ...pick(parseRuleDifferences(differences), true),
      },
    };
  });
}

function parseBefore(value: unknown): BeforeWaitron {
  const row = record(value, "beforeWaitron");
  function count(key: string) {
    const n = row[key];
    if (n === null || (n === undefined && key !== "owedMinutes")) return null;
    if (typeof n !== "number" || !Number.isSafeInteger(n) || n < 0) invalid(key);
    return n;
  }
  const { countFrom, owedBy } = row;
  if (countFrom !== null && !isRecordDate(countFrom)) invalid("countFrom");
  const workedMinutes = count("workedMinutes");
  if (workedMinutes !== null && (workedMinutes % 60 !== 0 || workedMinutes > 8784 * 60))
    invalid("workedMinutes");
  const owedMinutes = count("owedMinutes");
  if (owedBy !== null && !isRecordDate(owedBy)) invalid("owedBy");
  if ((owedMinutes ?? 0) > 0 !== (owedBy !== null)) invalid("owedBy");
  return { countFrom, workedMinutes, holidayDays: count("holidayDays"), owedMinutes, owedBy };
}

function parseContracts(
  input: unknown,
  stored: readonly StoredContract[],
  profileIds: ReadonlySet<unknown>,
  canManagePay: boolean,
): ContractDraft[] {
  if (!Array.isArray(input)) invalid("contracts");
  const unclaimed = byId(stored);
  return input.map((item: unknown) => {
    const { id, startDate, endDate, terms, beforeWaitron: before } = record(item, "contracts");
    const existing = claim(id, unclaimed);
    if (!isRecordDate(startDate)) invalid("startDate");
    if (endDate !== null && (!isRecordDate(endDate) || endDate < startDate)) invalid("endDate");
    const contract = { id: existing?.id ?? null, startDate, endDate };
    return {
      ...contract,
      terms: parseTerms(terms, contract, existing?.terms ?? [], profileIds, canManagePay),
      ...(before !== undefined && { beforeWaitron: parseBefore(before) }),
    };
  });
}

/** Terms that had begun may be left out only when none of their days are in the contract any more. */
function refuseStartedChanges(
  stored: readonly StoredContract[],
  drafts: readonly ContractDraft[],
  owners: Set<string>,
  today: string,
) {
  for (const contract of stored) {
    if (contract.startDate > today) continue;
    const draft = drafts.find(({ id }) => id === contract.id);
    if (!draft) throw new AppError("contract.started", {});
    if (owners.has(contract.id) && draft.startDate > today) invalid("startDate");
    const kept = new Set(draft.terms.map(({ id }) => id));
    for (const row of contract.terms) {
      if (kept.has(row.id) || row.startsOn > today) continue;
      const next = nextAfter(contract.terms, row.startsOn);
      const endedBefore = next !== undefined && next.startsOn <= draft.startDate;
      const beginsAfter = draft.endDate !== null && row.startsOn > draft.endDate;
      if (!endedBefore && !beginsAfter) throw new AppError("contract.started", {});
    }
    // Later terms may take the start only when they had begun by then.
    const later = contract.terms.slice(1).find(({ id }) => id === draft.terms[0]!.id);
    if (later && later.startsOn > draft.startDate) invalid("startsOn");
  }
}

/** Moving a start later may leave out only days that no closed month holds. */
async function refuseClosedStartLeftOut(
  tx: Transaction,
  stored: readonly StoredContract[],
  drafts: readonly ContractDraft[],
) {
  for (const { id, startDate: start, endDate } of stored) {
    const draft = drafts.find((row) => row.id === id);
    if (!draft || draft.startDate <= start) continue;
    const end =
      endDate !== null && endDate < draft.startDate ? addDay(endDate, 1) : draft.startDate;
    if ((await readClosures(tx, { period: { start, end } })).length)
      throw new AppError("contract.start_closed", {});
  }
}

// Pay can change only where terms begin. Only days in both the stored and the saved contract count.
function refuseChangedPay(stored: readonly StoredContract[], drafts: readonly ContractDraft[]) {
  const changed: string[] = [];
  for (const old of stored) {
    for (const draft of drafts) {
      const starts = [...old.terms, ...draft.terms].map((row) => row.startsOn);
      for (const day of starts) {
        if (
          day < old.startDate ||
          day < draft.startDate ||
          (old.endDate !== null && day > old.endDate) ||
          (draft.endDate !== null && day > draft.endDate)
        )
          continue;
        const before = inForce(old.terms, day)?.pay;
        const after = inForce(draft.terms, day)?.pay;
        if (
          !isDeepStrictEqual(
            before ? { ...before, toCheck: false } : null,
            after ? { ...after, toCheck: false } : null,
          )
        )
          changed.push(day);
      }
    }
  }
  const [startsOn] = changed.sort();
  if (startsOn) throw new AppError("contract.pay_change", { startsOn });
}

async function changeoverInForce(tx: Transaction): Promise<string> {
  const clock = await readVenueClock(tx);
  return cutoverForBusinessDay(clock, businessDayAt(clock, new Date()));
}

type LimitDraft = LimitValues & { id: string | null };

function parseLimits(input: unknown, stored: readonly PersonLimit[], dayCutover: string) {
  if (!Array.isArray(input)) invalidLimit("limits");
  const unclaimed = byId(stored);
  return input.map((item: unknown): LimitDraft => {
    if (typeof item !== "object" || item === null) invalidLimit("limits");
    const existing = claim((item as { id?: unknown }).id, unclaimed, invalidLimit);
    // A changeover moved since then may cut a stored limit, which must not stop every later save.
    if (existing) {
      const { id, personId } = existing;
      if (isDeepStrictEqual({ id, personId, ...parseLimit(item, null) }, existing)) return existing;
    }
    return { id: existing?.id ?? null, ...parseLimit(item, dayCutover) };
  });
}

async function insertLimit(
  tx: Transaction,
  managerId: string,
  personId: string,
  values: LimitValues,
): Promise<PersonLimit> {
  const [added] = await tx
    .insert(personLimits)
    .values({ ...values, personId, createdByPersonId: managerId })
    .returning(limitColumns);
  return added!;
}

async function saveLimits(
  tx: Transaction,
  managerId: string,
  personId: string,
  stored: readonly PersonLimit[],
  drafts: readonly LimitDraft[],
) {
  for (const { id } of stored)
    if (!drafts.some((draft) => draft.id === id))
      await tx.delete(personLimits).where(eq(personLimits.id, id));
  const storedLimits = byId(stored);
  for (const { id, ...values } of drafts)
    if (!id) await insertLimit(tx, managerId, personId, values);
    else if (!isDeepStrictEqual({ personId, id, ...values }, storedLimits.get(id)))
      await tx
        .update(personLimits)
        .set({ ...values, createdByPersonId: managerId, createdAt: nowIso() })
        .where(eq(personLimits.id, id));
}

async function raiseRevision(tx: Transaction, personId: string, current: number) {
  const revision = current + 1;
  await tx
    .insert(contractRevisions)
    .values({ personId, revision })
    .onConflictDoUpdate({ target: contractRevisions.personId, set: { revision } });
  return revision;
}

export async function addPersonLimit(
  tx: Transaction,
  managerId: string,
  personId: string,
  body: Record<string, unknown>,
) {
  const { revision: current } = await requirePerson(tx, personId);
  const values = parseLimit(body, await changeoverInForce(tx));
  const limit = await insertLimit(tx, managerId, personId, values);
  return { revision: await raiseRevision(tx, personId, current), limit };
}

export async function savePersonContracts(
  tx: Transaction,
  managerId: string,
  personId: string,
  body: Record<string, unknown>,
  canManagePay = false,
) {
  const found = await requirePerson(tx, personId, true);
  const { revision: current, contracts: stored } = found;
  if (body.revision !== current) throw new AppError("contract.changed", {});
  const profiles = await readProfileVersions(tx);
  const drafts = parseContracts(
    body.contracts,
    stored,
    new Set(profiles.map(({ id }) => id)),
    canManagePay,
  );
  const today = await venueToday(tx);
  refuseStartedChanges(stored, drafts, new Set(found.rows.map((row) => row.employmentId)), today);
  await refuseClosedStartLeftOut(tx, stored, drafts);
  refuseOverlaps(stored, drafts);
  if (!canManagePay) refuseChangedPay(stored, drafts);
  if (body.limits !== undefined) {
    const limits = parseLimits(body.limits, found.limits, await changeoverInForce(tx));
    await saveLimits(tx, managerId, personId, found.limits, limits);
  }

  // Rows left out go first: a new row may take the unique day of one that is removed.
  const keptTerms = new Set(drafts.flatMap(({ terms }) => terms.map(({ id }) => id)));
  for (const contract of stored) {
    for (const { id } of contract.terms)
      if (!keptTerms.has(id)) await tx.delete(employmentTerms).where(eq(employmentTerms.id, id));
    if (!drafts.some(({ id }) => id === contract.id))
      await tx.delete(employments).where(eq(employments.id, contract.id));
  }
  const storedTerms = byId(stored.flatMap(({ terms }) => terms));
  const previous = byId(stored);
  for (const draft of drafts) {
    const { id, startDate, endDate, terms } = draft;
    const values = { startDate, endDate };
    let employmentId = id;
    if (employmentId) {
      await tx.update(employments).set(values).where(eq(employments.id, employmentId));
    } else {
      const [added] = await tx
        .insert(employments)
        .values({ ...values, personId })
        .returning({ id: employments.id });
      employmentId = added!.id;
      draft.id = employmentId;
    }
    for (const { id: termsId, pay, ...row } of terms) {
      const recorded = {
        ...row,
        ...payColumns(pay ?? null),
        createdByPersonId: managerId,
        createdAt: nowIso(),
      };
      if (!termsId) await tx.insert(employmentTerms).values({ ...recorded, employmentId });
      else {
        const previous = storedTerms.get(termsId)!;
        const next = { id: termsId, pay, ...row };
        if (isDeepStrictEqual(next, previous)) continue;
        // Confirming pay does not change who recorded the terms.
        const onlyConfirmed =
          previous.pay?.toCheck &&
          isDeepStrictEqual(next, {
            ...previous,
            pay: { ...previous.pay, toCheck: false },
          });
        await tx
          .update(employmentTerms)
          .set(onlyConfirmed ? { payToCheck: false } : recorded)
          .where(eq(employmentTerms.id, termsId));
      }
    }
  }
  drafts.sort((a, b) => a.startDate.localeCompare(b.startDate));
  for (const { contracts, startsOn } of runsOf(drafts)) {
    const changed = [...contracts]
      .reverse()
      .find(
        ({ id, beforeWaitron }) =>
          beforeWaitron && !isDeepStrictEqual(beforeWaitron, previous.get(id!)?.beforeWaitron),
      );
    if (changed?.beforeWaitron) {
      if (changed.startDate > today) invalid("startDate");
      const before = changed.beforeWaitron;
      const ids = contracts.map((contract) => contract.id!);
      const first = await readFirstEffectiveClockInDate(tx);
      const { countFrom, holidayDays } = before;
      const saved = contracts.some(
        ({ id }) => previous.get(id!)?.beforeWaitron?.countFrom === countFrom,
      );
      if (
        countFrom &&
        (countFrom < startsOn || countFrom > today || (first && countFrom < first && !saved))
      )
        invalid("countFrom");
      if (holidayDays != null) {
        const day =
          countFrom ??
          (await defaultCountFrom(tx, { personId, contractStart: startsOn, now: new Date() }));
        const year = Number(day.slice(0, 4));
        const data = await readWorkRules(tx, { personIds: [personId] });
        const parts = yearParts(
          { ...data, contracts: data.contracts.filter((row) => ids.includes(row.employmentId)) },
          personId,
          {
            start: `${year}-01-01`,
            end: `${year + 1}-01-01`,
          },
        );
        const { forYear } = holidayYear({
          year,
          today,
          parts,
          country: await readCountryWork(tx),
          holidays: [],
          publicHolidays: [],
          before: null,
          earlier: [],
          payroll: 0,
          corrected: null,
        });
        if (holidayDays > forYear) invalid("holidayDays");
      }
      const [correction] = await tx
        .select({ at: sql<string | null>`max(${balanceCorrections.createdAt})` })
        .from(balanceCorrections)
        .where(inArray(balanceCorrections.employmentId, ids));
      const last = latest(
        correction?.at ?? "",
        found.rows.filter((row) => ids.includes(row.employmentId)).at(-1)?.createdAt ?? "",
      );
      const now = nowIso();
      const createdAt = last >= now ? new Date(Date.parse(last) + 1).toISOString() : now;
      await tx
        .insert(beforeWaitron)
        .values({ ...before, employmentId: changed.id!, createdAt, createdByPersonId: managerId });
    }
  }
  return { revision: await raiseRevision(tx, personId, current) };
}

import { isDeepStrictEqual } from "node:util";
import { asc, eq, inArray, ne } from "drizzle-orm";
import { nowIso, type Transaction } from "@waitron/db";
import { persons } from "@waitron/identity";
import { addDay, AppError } from "@waitron/shared";
import { refuseOverlaps } from "./contract-overlaps.js";
import { type Dated, inForce, nextAfter } from "./dated-changes.js";
import "./errors.js";
import { readClosures } from "./pay-period-reads.js";
import {
  type ContractPay,
  readContractPay,
  readSocialSecurity,
  savedPay,
  payColumns,
} from "./contract-pay.js";
import { isRecordDate } from "./record-dates.js";
import { readProfileVersions, venueToday } from "./rule-profiles.js";
import { employments } from "./schema/employments.js";
import { contractRevisions, employmentTerms } from "./schema/work-rules.js";
import { SHOWN_RULES } from "./shown-rules.js";
import { parseRuleDifferences, type RuleDifferences } from "./work-rules.js";

type DraftTerms = Dated & {
  pay?: ContractPay | null;
  fullTime: boolean;
  minutesPerWeek: number;
  profileId: string | null;
  differences: RuleDifferences;
};
export interface ContractDraft {
  id: string | null;
  startDate: string;
  endDate: string | null;
  terms: DraftTerms[];
}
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

const person = { personId: persons.id, name: persons.displayName, status: persons.status };

export async function readContracts(tx: Transaction, withPay = false) {
  const people = await tx
    .select(person)
    .from(persons)
    .where(ne(persons.status, "suspended"))
    .orderBy(asc(persons.displayName), asc(persons.id));
  const contracts = await readStored(
    tx,
    people.map(({ personId }) => personId),
    withPay,
  );
  return {
    today: await venueToday(tx),
    ...(withPay && { socialSecurityBasisPoints: await readSocialSecurity(tx) }),
    people: people.map((row) => ({ ...row, contracts: contracts.get(row.personId)! })),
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
  return { person: found, revision: saved?.revision ?? 0, contracts };
}

export async function readPersonContracts(tx: Transaction, personId: string, withPay = false) {
  return {
    today: await venueToday(tx),
    ...(withPay && { socialSecurityBasisPoints: await readSocialSecurity(tx) }),
    ...(await requirePerson(tx, personId, withPay)),
    profiles: await readProfileVersions(tx),
  };
}

function record(value: unknown, field: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) invalid(field);
  return value as Record<string, unknown>;
}

/** The stored row an id names, or `undefined` for a new one. Each row may be named once. */
function claim<T extends { id: string }>(id: unknown, unclaimed: Map<string, T>): T | undefined {
  if (id === null) return undefined;
  const row = typeof id === "string" ? unclaimed.get(id) : undefined;
  if (!row) invalid("id");
  unclaimed.delete(row.id);
  return row;
}

const byId = <T extends { id: string }>(rows: readonly T[]) =>
  new Map(rows.map((row) => [row.id, row]));

const shown = new Set<string>(SHOWN_RULES);
const pick = (differences: RuleDifferences, displayed: boolean): RuleDifferences =>
  Object.fromEntries(Object.entries(differences).filter(([key]) => shown.has(key) === displayed));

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
    const pay = savedPay(
      fields,
      canManagePay,
      !existing && i > 0 && canManagePay ? precedingPay : (source?.pay ?? null),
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

function parseContracts(
  input: unknown,
  stored: readonly StoredContract[],
  profileIds: ReadonlySet<unknown>,
  canManagePay: boolean,
): ContractDraft[] {
  if (!Array.isArray(input)) invalid("contracts");
  const unclaimed = byId(stored);
  return input.map((item: unknown) => {
    const { id, startDate, endDate, terms } = record(item, "contracts");
    const existing = claim(id, unclaimed);
    if (!isRecordDate(startDate)) invalid("startDate");
    if (endDate !== null && (!isRecordDate(endDate) || endDate < startDate)) invalid("endDate");
    const contract = { id: existing?.id ?? null, startDate, endDate };
    return {
      ...contract,
      terms: parseTerms(terms, contract, existing?.terms ?? [], profileIds, canManagePay),
    };
  });
}

/** Terms that had begun may be left out only when none of their days are in the contract any more. */
function refuseStartedChanges(
  stored: readonly StoredContract[],
  drafts: readonly ContractDraft[],
  today: string,
) {
  for (const contract of stored) {
    if (contract.startDate > today) continue;
    const draft = drafts.find(({ id }) => id === contract.id);
    if (!draft) throw new AppError("contract.started", {});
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

// Pay can change only at a terms boundary. Days outside either contract do not survive the edit.
function refuseChangedPay(stored: readonly StoredContract[], drafts: readonly ContractDraft[]) {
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
          throw new AppError("contract.pay_change", { startsOn: day });
      }
    }
  }
}

export async function savePersonContracts(
  tx: Transaction,
  managerId: string,
  personId: string,
  body: Record<string, unknown>,
  canManagePay = false,
) {
  const { revision: current, contracts: stored } = await requirePerson(tx, personId, true);
  if (body.revision !== current) throw new AppError("contract.changed", {});
  const profiles = await readProfileVersions(tx);
  const drafts = parseContracts(
    body.contracts,
    stored,
    new Set(profiles.map(({ id }) => id)),
    canManagePay,
  );
  const today = await venueToday(tx);
  refuseStartedChanges(stored, drafts, today);
  await refuseClosedStartLeftOut(tx, stored, drafts);
  refuseOverlaps(stored, drafts);
  if (!canManagePay) refuseChangedPay(stored, drafts);

  // Rows left out go first: a new row may take the unique day of one that is removed.
  const keptTerms = new Set(drafts.flatMap(({ terms }) => terms.map(({ id }) => id)));
  for (const contract of stored) {
    for (const { id } of contract.terms)
      if (!keptTerms.has(id)) await tx.delete(employmentTerms).where(eq(employmentTerms.id, id));
    if (!drafts.some(({ id }) => id === contract.id))
      await tx.delete(employments).where(eq(employments.id, contract.id));
  }
  const storedTerms = byId(stored.flatMap(({ terms }) => terms));
  for (const { id, startDate, endDate, terms } of drafts) {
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
  const revision = current + 1;
  await tx
    .insert(contractRevisions)
    .values({ personId, revision })
    .onConflictDoUpdate({ target: contractRevisions.personId, set: { revision } });
  return { revision };
}

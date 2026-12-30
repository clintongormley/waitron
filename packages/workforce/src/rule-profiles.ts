import { eq } from "drizzle-orm";
import { foldForUniqueness, readSettings, readVenueClock, type Transaction } from "@waitron/db";
import { addDay, AppError, businessDayAt } from "@waitron/shared";
import { readWorkDefaults, WORKFORCE_SETTINGS } from "./pay-periods.js";
import { isRecordDate, nextDate } from "./record-dates.js";
import { employments } from "./schema/employments.js";
import {
  employmentTerms,
  ruleProfiles,
  ruleProfileVersions as versions,
} from "./schema/work-rules.js";
import type { RuleFigures } from "@waitron/country";
import { inForce } from "./dated-changes.js";
import { SHOWN_RULES } from "./shown-rules.js";
import { parseRuleFigures } from "./work-rules.js";

export function profileFigures(stored: RuleFigures, input: unknown): RuleFigures {
  if (!input || typeof input !== "object" || Array.isArray(input)) invalid("figures");
  const values = input as Record<string, unknown>;
  const shown = Object.fromEntries(SHOWN_RULES.map((key) => [key, values[key]]));
  return parseRuleFigures({ ...stored, ...shown });
}

async function today(tx: Transaction) {
  return businessDayAt(await readVenueClock(tx), new Date());
}

async function profileUses(tx: Transaction) {
  const terms = await tx
    .select({
      employment: employmentTerms.employmentId,
      personId: employments.personId,
      profileId: employmentTerms.profileId,
      from: employmentTerms.startsOn,
      end: employments.endDate,
    })
    .from(employmentTerms)
    .innerJoin(employments, eq(employmentTerms.employmentId, employments.id))
    .orderBy(employmentTerms.employmentId, employmentTerms.startsOn);
  return terms.map(({ employment, personId, profileId, from, end }, i) => {
    const next = terms[i + 1];
    const before = next?.employment === employment ? next.from : end ? nextDate(end) : null;
    return { profileId, personId, from, before };
  });
}

export async function readRuleProfiles(tx: Transaction) {
  const defaults = await readWorkDefaults(tx);
  const { revision, doc } = await readSettings(tx, WORKFORCE_SETTINGS);
  const profiles = await tx
    .select({ id: ruleProfiles.id, name: ruleProfiles.name, revision: ruleProfiles.revision })
    .from(ruleProfiles)
    .orderBy(ruleProfiles.nameFolded);
  const rows = await tx.select().from(versions).orderBy(versions.startsOn);
  const uses = await profileUses(tx);
  return {
    today: await today(tx),
    venue: { revision, break: doc.break ?? defaults.breakRule },
    start: defaults.profileStart,
    profiles: profiles.map((profile) => ({
      ...profile,
      versions: rows
        .filter((row) => row.profileId === profile.id)
        .map(({ id, startsOn, figures }) => ({ id, startsOn, figures })),
      uses: uses
        .filter((row) => row.profileId === profile.id)
        .map(({ personId, from, before }) => ({ personId, from, before })),
    })),
  };
}

function invalid(field: string): never {
  throw new AppError("work_rules.invalid", { field });
}

async function profileName(tx: Transaction, input: unknown, id?: string) {
  const name = (typeof input === "string" && input.trim()) || invalid("name");
  const nameFolded = foldForUniqueness(name);
  if (!nameFolded) invalid("name");
  const [match] = await tx
    .select({ id: ruleProfiles.id })
    .from(ruleProfiles)
    .where(eq(ruleProfiles.nameFolded, nameFolded));
  if (match && match.id !== id) throw new AppError("rule_profile.name_taken", {});
  return { name, nameFolded };
}

export async function createRuleProfile(
  tx: Transaction,
  personId: string,
  body: Record<string, unknown>,
) {
  const name = await profileName(tx, body.name);
  const figures = profileFigures((await readWorkDefaults(tx)).profileStart, body.figures);
  const [profile] = await tx.insert(ruleProfiles).values(name).returning();
  await tx.insert(versions).values({
    profileId: profile!.id,
    startsOn: await today(tx),
    figures,
    createdByPersonId: personId,
  });
  return { id: profile!.id, revision: profile!.revision };
}

async function requireProfile(tx: Transaction, id: string) {
  const [profile] = await tx.select().from(ruleProfiles).where(eq(ruleProfiles.id, id));
  if (!profile) throw new AppError("rule_profile.not_found", {});
  return profile;
}

export async function saveRuleProfile(
  tx: Transaction,
  personId: string,
  id: string,
  body: Record<string, unknown>,
) {
  const profile = await requireProfile(tx, id);
  if (profile.revision !== body.revision) throw new AppError("rule_profile.changed", {});
  const name = await profileName(tx, body.name, id);
  const saved = await tx
    .select()
    .from(versions)
    .where(eq(versions.profileId, id))
    .orderBy(versions.startsOn);
  const changes = body.versions;
  if (!Array.isArray(changes) || !changes.length) invalid("versions");
  const currentDay = await today(tx);
  const drafts = changes as { id: unknown; startsOn: unknown; figures: unknown }[];
  const kept = new Set(drafts.map((change) => change?.id));
  // A replacement may need the same unique date as the planned change it removes.
  for (const row of saved) {
    if (kept.has(row.id)) continue;
    if (row === saved[0] || row.startsOn <= currentDay) invalid("versions");
    await tx.delete(versions).where(eq(versions.id, row.id));
  }
  let previous = "";
  let firstChange = "";
  for (const change of drafts) {
    if (!isRecordDate(change?.startsOn) || change.startsOn <= previous) invalid("startsOn");
    const { startsOn } = change;
    firstChange ||= startsOn;
    previous = startsOn;
    const existing = saved.find((row) => row.id === change.id);
    if (existing) {
      if (existing.startsOn !== startsOn) invalid("startsOn");
      const figures = profileFigures(existing.figures, change.figures);
      // The first row supplies every earlier day. Its creation date must not undo a backdated change.
      const from =
        existing === saved[0] && firstChange < startsOn ? addDay(firstChange, -1) : startsOn;
      await tx
        .update(versions)
        .set({ figures, startsOn: from })
        .where(eq(versions.id, existing.id));
    } else {
      if (change.id !== null || saved.some((row) => kept.has(row.id) && row.startsOn === startsOn))
        invalid("versions");
      const source = inForce(saved, startsOn) ?? saved[0];
      if (!source) invalid("versions");
      const figures = profileFigures(source.figures, change.figures);
      await tx
        .insert(versions)
        .values({ profileId: id, startsOn, figures, createdByPersonId: personId });
    }
  }
  const revision = profile.revision + 1;
  await tx
    .update(ruleProfiles)
    .set({ ...name, revision })
    .where(eq(ruleProfiles.id, id));
  return { id, revision };
}

export async function deleteRuleProfile(tx: Transaction, id: string) {
  await requireProfile(tx, id);
  const people = await tx
    .selectDistinct({ personId: employments.personId })
    .from(employmentTerms)
    .innerJoin(employments, eq(employmentTerms.employmentId, employments.id))
    .where(eq(employmentTerms.profileId, id));
  if (people.length) throw new AppError("rule_profile.in_use", { people: people.length });
  await tx.delete(versions).where(eq(versions.profileId, id));
  await tx.delete(ruleProfiles).where(eq(ruleProfiles.id, id));
}

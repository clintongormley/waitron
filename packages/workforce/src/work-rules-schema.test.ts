import { NEUTRAL_WORK_RULES } from "@waitron/country";
import {
  CHECK_VIOLATION,
  CORE_MIGRATIONS,
  UNIQUE_VIOLATION,
  captureError,
  engineErrorMessage,
  isRefusal,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { foldForUniqueness } from "@waitron/shared";
import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { seedEmployment, seedPerson } from "../test/fixtures.js";
import { WORKFORCE_MIGRATIONS } from "./migrations.js";
import {
  contractRevisions,
  employmentTerms,
  ruleProfiles,
  ruleProfileVersions,
} from "./schema/index.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS, WORKFORCE_MIGRATIONS] });
const figures = NEUTRAL_WORK_RULES.profileStart;

const profile = async (name: string) => {
  const [row] = await suite.db
    .insert(ruleProfiles)
    .values({ name, nameFolded: foldForUniqueness(name) })
    .returning();
  return row!;
};

it("refuses two profiles whose names differ only in case, an accented capital included", async () => {
  expect(await profile("Élite")).toMatchObject({ name: "Élite", revision: 1 });
  expect(isRefusal(await captureError(() => profile("élite")), UNIQUE_VIOLATION)).toBe(true);
  await profile("Elite");
});

it("refuses two versions of one profile from the same day", async () => {
  const [{ id: profileId }, { id: other }] = [await profile("Kitchen"), await profile("Bar")];
  const add = (id: string, startsOn: string) =>
    suite.db.insert(ruleProfileVersions).values({ profileId: id, startsOn, figures });
  await add(profileId, "2026-01-01");
  expect(isRefusal(await captureError(() => add(profileId, "2026-01-01")), UNIQUE_VIOLATION)).toBe(
    true,
  );
  await add(profileId, "2026-02-01");
  await add(other, "2026-01-01");
});

it("refuses two terms of one contract from the same day, and minutes that are not a whole number a week can have", async () => {
  const employmentId = await seedEmployment(suite.db, { personId: await seedPerson(suite.db) });
  const add = (startsOn: string, minutesPerWeek: number) =>
    suite.db
      .insert(employmentTerms)
      .values({ employmentId, startsOn, fullTime: false, minutesPerWeek })
      .returning();
  expect(await add("2026-01-01", 0)).toMatchObject([
    { profileId: null, differences: {}, createdByPersonId: null },
  ]);
  expect(isRefusal(await captureError(() => add("2026-01-01", 1200)), UNIQUE_VIOLATION)).toBe(true);
  await add("2026-02-01", 10080);
  for (const minutes of [10081, -1, 1200.5]) {
    const error = await captureError(() => add("2026-03-01", minutes));
    expect(isRefusal(error, CHECK_VIOLATION)).toBe(true);
    expect(engineErrorMessage(error)).toMatch(/employment_terms_minutes_ck/);
  }
});

it("counts the saves of a profile and of a person's contracts in whole numbers from 1", async () => {
  const { id } = await profile("Kitchen");
  const personId = await seedPerson(suite.db);
  await suite.db.insert(contractRevisions).values({ personId, revision: 1 });
  for (const revision of [0, 1.5]) {
    const profiles = suite.db.update(ruleProfiles).set({ revision }).where(eq(ruleProfiles.id, id));
    const contracts = suite.db.update(contractRevisions).set({ revision });
    for (const [save, name] of [
      [profiles, /rule_profiles_revision_ck/],
      [contracts, /contract_revisions_revision_ck/],
    ] as const) {
      const error = await captureError(() => save);
      expect(isRefusal(error, CHECK_VIOLATION), `${revision} ${name}`).toBe(true);
      expect(engineErrorMessage(error)).toMatch(name);
    }
  }
});

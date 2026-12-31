import { CORE_MIGRATIONS, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { expect, it } from "vitest";
import { seedEmployment, seedPerson } from "../test/fixtures.js";
import * as api from "./index.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS, api.WORKFORCE_MIGRATIONS] });

it("reads dated rules for the selected people without their pay, and the venue's own break", async () => {
  expect(api.readWorkRules).toBeTypeOf("function");
  const db = suite.db;
  const personId = await seedPerson(db);
  const employmentId = await seedEmployment(db, { personId });
  await seedEmployment(db, { personId: await seedPerson(db, "Ben") });
  const [profile] = await db
    .insert(api.ruleProfiles)
    .values({ name: "Bar", nameFolded: "bar" })
    .returning();
  const figures = (await api.readCountryWork(db)).profileStart;
  const startsOn = "2026-01-01";
  const profileId = profile!.id;
  await db.insert(api.ruleProfileVersions).values({ profileId, startsOn, figures });
  const terms = {
    startsOn,
    fullTime: false,
    minutesPerWeek: 1800,
    profileId,
    differences: { maxDayMinutes: 420 },
  };
  const [row] = await db
    .insert(api.employmentTerms)
    .values({ employmentId, ...terms })
    .returning();
  const breakRule = { minutes: 21, overMinutes: 300, counts: true };
  await withTransaction(db, (tx) => api.setBreakRule(tx, breakRule));
  expect(await api.readWorkRules(db, { personIds: [personId] })).toEqual({
    limits: [],
    breakRule,
    profiles: [{ id: profileId, name: "Bar", versions: [{ startsOn, figures }] }],
    contracts: [
      {
        personId,
        employmentId,
        startDate: startsOn,
        endDate: null,
        terms: [{ id: row!.id, ...terms }],
      },
    ],
  });
  expect((await api.readWorkRules(db)).contracts).toHaveLength(2);
  expect((await api.readWorkRules(db, { personIds: [] })).contracts).toEqual([]);
});

it("returns only the selected people's limits, even without contracts, without author details", async () => {
  const db = suite.db;
  const personId = await seedPerson(db);
  const other = await seedPerson(db, "Ben");
  const values = { kind: "cannot" as const, weekdays: [2] };
  const [row] = await db
    .insert(api.personLimits)
    .values([
      { personId, ...values, createdByPersonId: other },
      { personId: other, ...values },
    ])
    .returning();
  expect((await api.readWorkRules(db, { personIds: [personId] })).limits).toEqual([
    {
      id: row!.id,
      personId,
      ...values,
      startsAt: null,
      endsAt: null,
      fromDate: null,
      untilDate: null,
    },
  ]);
  expect((await api.readWorkRules(db, { personIds: [] })).limits).toEqual([]);
  expect((await api.readWorkRules(db)).limits).toHaveLength(2);
  expect((await api.readWorkRules(db, { includeLimits: false })).limits).toEqual([]);
});

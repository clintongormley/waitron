import { expect, it, onTestFinished, vi } from "vitest";
import { NEUTRAL_WORK_RULES, type RuleFigures } from "@waitron/country";
import { eq, sql } from "drizzle-orm";
import * as packs from "@waitron/country-packs";
import { CORE_MIGRATIONS, newId, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { persons } from "@waitron/identity";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { routed } from "../test/contracts.js";
import { seedEmployment, seedFixtureVenue, seedPerson } from "../test/fixtures.js";
import { applyFrom, inForce, nextAfter } from "./dated-changes.js";
import { WORKFORCE_CONFIGURATION_TRANSFER } from "./configuration-transfer.js";
import { createRuleProfile, profileFigures, saveRuleProfile } from "./rule-profiles.js";
import { WORKFORCE_MIGRATIONS } from "./migrations.js";
import { ruleProfileVersions } from "./schema/work-rules.js";

it("takes the displayed rules including annual limits by value", () => {
  const stored = structuredClone(NEUTRAL_WORK_RULES.profileStart);
  stored.yearToleranceBasisPoints = 24;
  stored.extraHours.months = 7;
  const split = { ...stored.split, minPartMinutes: 45 };
  const saved = profileFigures(stored, {
    maxDayMinutes: 450,
    maxWeekMinutes: 1800,
    maxExtraWeekMinutes: 0,
    minRestMinutes: null,
    daysOff: "two_days",
    maxDaysInRow: 6,
    maxStretchMinutes: 330,
    night: { startMinute: 1320, endMinute: 360, warn: true, extraBasisPoints: 2500 },
    noticeDays: 5,
    split,
    yearToleranceBasisPoints: 99,
    allowanceEnabled: false,
    maxPaidYearMinutes: 3750,
    makeUpMonths: 9,
    maxAdditionalYearBasisPoints: 4012,
    fullTimeYearMinutes: 108000,
    holidayDays: 23,
    publicHolidaysUseLeave: true,
    extraHours: { ...stored.extraHours, kind: "either" },
    holidayExtraBasisPoints: 0,
  });
  expect(saved).toEqual({
    ...stored,
    maxDayMinutes: 450,
    maxWeekMinutes: 1800,
    maxExtraWeekMinutes: 0,
    minRestMinutes: null,
    daysOff: "two_days",
    maxDaysInRow: 6,
    maxStretchMinutes: 330,
    night: { startMinute: 1320, endMinute: 360, warn: true, extraBasisPoints: 2500 },
    noticeDays: 5,
    split,
    yearToleranceBasisPoints: 99,
    allowanceEnabled: false,
    maxPaidYearMinutes: 3750,
    makeUpMonths: 9,
    maxAdditionalYearBasisPoints: 4012,
    fullTimeYearMinutes: 108000,
    holidayDays: 23,
    publicHolidaysUseLeave: true,
    extraHours: { ...stored.extraHours, kind: "either" },
    holidayExtraBasisPoints: 0,
  });
  stored.extraHours.months = 8;
  split.minPartMinutes = 90;
  expect(saved.extraHours.months).toBe(7);
  expect(saved.split.minPartMinutes).toBe(45);
});

it("refuses a missing figure instead of silently turning off a check", () => {
  const rest: Partial<typeof NEUTRAL_WORK_RULES.profileStart> = {
    ...NEUTRAL_WORK_RULES.profileStart,
  };
  delete rest.maxDayMinutes;
  expect(() => profileFigures(NEUTRAL_WORK_RULES.profileStart, rest)).toThrow(
    expect.objectContaining({ code: "work_rules.invalid", params: { field: "maxDayMinutes" } }),
  );
});

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS, WORKFORCE_MIGRATIONS] });
const figures = {
  ...NEUTRAL_WORK_RULES.profileStart,
  yearToleranceBasisPoints: 47,
  maxDayMinutes: 440,
  maxWeekMinutes: 1800,
  maxExtraWeekMinutes: 0,
  minRestMinutes: null,
  daysOff: null,
  maxDaysInRow: null,
  maxStretchMinutes: null,
  split: NEUTRAL_WORK_RULES.profileStart.split,
  noticeDays: null,
  fullTimeYearMinutes: null,
  holidayDays: 30,
  publicHolidaysUseLeave: true,
  extraHours: NEUTRAL_WORK_RULES.profileStart.extraHours,
  night: { startMinute: 1320, endMinute: 360, warn: false, extraBasisPoints: null },
  holidayExtraBasisPoints: null,
};

interface Profile {
  id: string;
  revision: number;
  name: string;
  versions: { id: string; startsOn: string; figures: RuleFigures }[];
  uses: { personId: string; from: string; before: string | null }[];
}

async function manager(rest: number | null = null) {
  const { app, cookie } = await routed(suite.db, "manager");
  const request = (method: string, suffix = "", body?: unknown) =>
    app.request("/management-api/rule-profiles" + suffix, {
      method,
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const read = async () => {
    const response = await request("GET");
    expect(response.status).toBe(200);
    return (await response.json()) as { today: string; start: RuleFigures; profiles: Profile[] };
  };
  const create = (name: string) =>
    request("POST", "", { name, figures: { ...figures, minRestMinutes: rest } });
  const created = await create("Floor");
  expect(created.status).toBeGreaterThanOrEqual(200);
  expect(created.status).toBeLessThan(300);
  const { profiles } = await read();
  expect(profiles).toHaveLength(1);
  const profile = profiles[0]!;
  const url = "/" + profile.id;
  return {
    read,
    create,
    profile,
    remove: () => request("DELETE", url),
    save: (versions: unknown[], name = "Kitchen", revision = profile.revision) =>
      request("PUT", url, { revision, name, versions }),
  };
}

it("starts from the venue pack and saves the manager's displayed figures", async () => {
  const { profile, read } = await manager();
  const start = packs.getCountryPack("ES")!.work!.profileStart;
  const list = await read();
  expect(list.start).toEqual(start);
  expect(list).toHaveProperty("countryCode", "ES");
  const first = profile.versions[0]!;
  expect(inForce(profile.versions, list.today)).toBe(first);
  WORKFORCE_CONFIGURATION_TRANSFER.validate({
    rule_profiles: [
      { id: profile.id, name: profile.name, name_folded: "floor", revision: profile.revision },
    ],
    rule_profile_versions: [
      { profile_id: profile.id, starts_on: first.startsOn, figures: JSON.stringify(first.figures) },
    ],
  });
  expect(profile).toMatchObject({
    name: "Floor",
    revision: 1,
    uses: [],
    versions: [{ startsOn: "0001-01-01", figures: { ...start, ...figures } }],
  });
});

it("applies a night premium from February without changing January", async () => {
  const { profile, read, save } = await manager();
  const night = { ...figures.night, extraBasisPoints: 2500 };
  expect(
    (
      await save([
        profile.versions[0],
        { id: null, startsOn: "2027-02-01", figures: { ...figures, night } },
      ])
    ).ok,
  ).toBe(true);
  const versions = (await read()).profiles[0]!.versions;
  expect(inForce(versions, "2027-01-31")!.figures.night.extraBasisPoints).toBeNull();
  expect(inForce(versions, "2027-02-01")!.figures.night.extraBasisPoints).toBe(2500);
});

it("saves the edited yearly percentage when the pack changes before an edit", async () => {
  const pack = packs.getCountryPack("ES")!;
  const start = { ...pack.work!.profileStart, yearToleranceBasisPoints: 47 };
  const lookup = vi.spyOn(packs, "getCountryPack").mockReturnValue({
    ...pack,
    work: { ...pack.work!, profileStart: start },
  });
  const { profile, read, save } = await manager().finally(() => lookup.mockRestore());
  expect(profile.versions[0]!.figures.yearToleranceBasisPoints).toBe(47);
  const edited = { ...figures, maxDayMinutes: 410, yearToleranceBasisPoints: 99 };
  expect((await save([{ ...profile.versions[0], figures: edited }])).ok).toBe(true);
  expect((await read()).profiles[0]!.versions[0]!.figures).toEqual({
    ...start,
    ...figures,
    maxDayMinutes: 410,
    yearToleranceBasisPoints: 99,
  });
});

it("refuses a second spelling in capitals", async () => {
  const { create, read } = await manager();
  const duplicate = await create("FLOOR");
  expect(duplicate.status).toBe(409);
  expect(await duplicate.json()).toMatchObject({ error: { code: "rule_profile.name_taken" } });
  expect((await read()).profiles).toHaveLength(1);
});

it("leaves the name, revision and first figures intact if the second version fails", async () => {
  const { profile, read, save } = await manager();
  const refused = await save([
    { ...profile.versions[0], figures: { ...figures, maxDayMinutes: 400 } },
    { id: null, startsOn: "2099-01-01", figures: { ...figures, maxDayMinutes: -1 } },
  ]);
  expect(refused.status).toBe(400);
  expect(await refused.json()).toMatchObject({
    error: { code: "work_rules.invalid", params: { field: "maxDayMinutes" } },
  });
  expect((await read()).profiles).toEqual([profile]);
});

it("keeps the saved profiles when a new one has no figures or a save has no versions", async () => {
  const { profile, read, save } = await manager();
  await expect(
    withTransaction(suite.db, (tx) =>
      createRuleProfile(tx, "unused", { name: "Bar", figures: null }),
    ),
  ).rejects.toMatchObject({ code: "work_rules.invalid", params: { field: "figures" } });
  const refused = await save(null as never);
  expect(refused.status).toBe(400);
  expect(await refused.json()).toMatchObject({
    error: { code: "work_rules.invalid", params: { field: "versions" } },
  });
  expect((await read()).profiles).toEqual([profile]);
});

it("keeps the earlier rules and refuses a stale save after scheduling a change", async () => {
  const { profile, read, save } = await manager();
  const later = { id: null, startsOn: "2099-01-01", figures: { ...figures, maxDayMinutes: 390 } };
  expect((await save([...profile.versions, later])).ok).toBe(true);
  const stale = await save(profile.versions, "Bar");
  expect(stale.status).toBe(409);
  expect(await stale.json()).toMatchObject({ error: { code: "rule_profile.changed" } });
  expect((await read()).profiles).toMatchObject([
    {
      revision: 2,
      name: "Kitchen",
      versions: [profile.versions[0], { startsOn: later.startsOn, figures: later.figures }],
    },
  ]);
});

it("cannot replace the first version with only a future one", async () => {
  const { profile, save, read } = await manager();
  const refused = await save([{ id: null, startsOn: "2099-01-01", figures }]);
  expect(refused.status).toBe(400);
  expect(await refused.json()).toMatchObject({ error: { code: "work_rules.invalid" } });
  expect((await read()).profiles).toEqual([profile]);
});

it.each([null, "2026-02-01"])(
  "keeps a profile used by a contract with exclusive end %s",
  async (before) => {
    const { profile, remove, read } = await manager();
    const [worker] = await seedPersons(suite.db, {
      displayName: "Sam",
      role: "staff",
      pinHash: "scrypt$00$00",
    });
    const personId = worker!.id;
    const employment = await seedEmployment(suite.db, { personId });
    if (before)
      await suite.db.run(
        sql`update employments set end_date = '2026-01-31' where id = ${employment}`,
      );
    await suite.db.run(sql`insert into employment_terms
    (id, employment_id, starts_on, full_time, minutes_per_week, profile_id, created_at)
    values (${newId()}, ${employment}, '2026-01-01', 1, 1800, ${profile.id}, '2026-01-01T10:00:00.000Z')`);
    const refused = await remove();
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({
      error: { code: "rule_profile.in_use", params: { people: 1 } },
    });
    expect((await read()).profiles[0]!.uses).toEqual([{ personId, from: "2026-01-01", before }]);
    await suite.db.run(sql`insert into employment_terms
      (id, employment_id, starts_on, full_time, minutes_per_week, profile_id, created_at)
      values (${newId()}, ${employment}, '2026-01-15', 1, 1800, null, '2026-01-15T10:00:00.000Z')`);
    expect((await read()).profiles[0]!.uses).toEqual([
      { personId, from: "2026-01-01", before: "2026-01-15" },
    ]);
  },
);

it("deletes an unused profile and reports its absence on a second delete", async () => {
  const { remove, read } = await manager();
  expect((await remove()).ok).toBe(true);
  expect((await read()).profiles).toEqual([]);
  const gone = await remove();
  expect(gone.status).toBe(404);
  expect(await gone.json()).toMatchObject({ error: { code: "rule_profile.not_found" } });
});

it("refuses an invalid yearly percentage from the client", () => {
  expect(() =>
    profileFigures(NEUTRAL_WORK_RULES.profileStart, { ...figures, yearToleranceBasisPoints: -1 }),
  ).toThrow(
    expect.objectContaining({
      code: "work_rules.invalid",
      params: { field: "yearToleranceBasisPoints" },
    }),
  );
});

it("refuses a new id on an existing date without losing the saved figures", async () => {
  const { profile, save, read } = await manager();
  const refused = await save([{ ...profile.versions[0], id: null }]);
  expect(refused.status).toBe(400);
  expect(await refused.json()).toMatchObject({ error: { code: "work_rules.invalid" } });
  expect((await read()).profiles).toEqual([profile]);
});

it.each(["2026-12-15", "2026-12-30"])(
  "keeps the original rest before a change from %s",
  async (from) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-30T14:00:00Z"));
    try {
      const { profile, save, read } = await manager(720);
      const changes = applyFrom<{ id: string | null; startsOn: string; figures: RuleFigures }>(
        profile.versions,
        from,
        { figures: { ...profile.versions[0]!.figures, minRestMinutes: 600 } },
      );
      expect((await save(changes)).status).toBe(200);
      const { versions } = (await read()).profiles[0]!;
      expect(
        ["2026-12-01", "2026-12-20", "2027-01-05"].map(
          (day) => (inForce(versions, day) ?? versions[0]!).figures.minRestMinutes,
        ),
      ).toEqual([720, from === "2026-12-15" ? 600 : 720, 600]);
      expect(nextAfter(changes, from)).toBeUndefined();
      expect(versions[0]!.id).toBe(profile.versions[0]!.id);
      expect((await save([versions[0]], "Kitchen", 2)).status).toBe(400);
      expect((await read()).profiles[0]!.versions).toEqual(versions);
    } finally {
      vi.useRealTimers();
    }
  },
);

it("replaces a removed future change on the same day and can remove it entirely", async () => {
  const { profile, save, read } = await manager();
  const planned = { id: null, startsOn: "2099-01-01", figures };
  expect((await save([...profile.versions, planned], profile.name)).status).toBe(200);
  const replacement = { ...planned, figures: { ...figures, maxDayMinutes: 350 } };
  expect((await save([...profile.versions, replacement], profile.name, 2)).status).toBe(200);
  expect((await read()).profiles[0]!.versions).toMatchObject([
    profile.versions[0],
    { figures: replacement.figures },
  ]);
  expect((await save(profile.versions, profile.name, 3)).status).toBe(200);
  expect((await read()).profiles[0]!.versions).toEqual(profile.versions);
});

it("refuses a version from another profile, a moved date and unordered dates", async () => {
  const { profile, save, read, create } = await manager();
  expect((await create("Bar")).ok).toBe(true);
  const { profiles } = await read();
  const other = profiles.find((row) => row.id !== profile.id)!.versions[0]!;
  const first = profile.versions[0]!;
  const future = { id: null, startsOn: "2099-01-01", figures };
  for (const changes of [
    [first, { ...future, id: other.id }],
    [{ ...first, startsOn: future.startsOn }],
    [future, first],
    [{ ...first, id: null }, first],
  ]) {
    const refusal = await save(changes);
    expect(refusal.status).toBe(400);
    expect(await refusal.json()).toMatchObject({ error: { code: "work_rules.invalid" } });
  }
  expect((await read()).profiles).toEqual(profiles);
});

it("names whoever changed a version's figures, and keeps who typed the versions sent back", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  onTestFinished(() => void vi.useRealTimers());
  vi.setSystemTime(new Date("2026-12-30T14:00:00Z"));
  await seedFixtureVenue(suite.db);
  const [ana, bob] = [await seedPerson(suite.db, "Ana"), await seedPerson(suite.db, "Bob")];
  const { id } = await withTransaction(suite.db, (tx) =>
    createRuleProfile(tx, ana, { name: "Floor", figures }),
  );
  const stored = () =>
    suite.db
      .select({
        id: ruleProfileVersions.id,
        startsOn: ruleProfileVersions.startsOn,
        figures: ruleProfileVersions.figures,
        by: persons.displayName,
        at: ruleProfileVersions.createdAt,
      })
      .from(ruleProfileVersions)
      .innerJoin(persons, eq(ruleProfileVersions.createdByPersonId, persons.id))
      .orderBy(ruleProfileVersions.startsOn);
  const save = (by: string, revision: number, versions: unknown[]) =>
    withTransaction(suite.db, (tx) =>
      saveRuleProfile(tx, by, id, { revision, name: "Floor", versions }),
    );
  await save(ana, 1, [...(await stored()), { id: null, startsOn: "2027-02-01", figures }]);
  const [first, second] = await stored();
  const reversed = (value: object) => Object.fromEntries(Object.entries(value).reverse());
  const sameFirst = {
    ...first,
    figures: reversed({ ...first!.figures, split: reversed(first!.figures.split) }),
  };

  vi.setSystemTime(new Date("2026-12-30T14:01:00Z"));
  await save(bob, 2, [sameFirst, second]);
  expect(await stored()).toEqual([first, second]);

  const split = { ...second!.figures.split, minPartMinutes: 1 };
  await save(bob, 3, [sameFirst, { ...second, figures: { ...second!.figures, split } }]);
  expect((await stored()).map(({ by, at }) => ({ by, at }))).toEqual([
    { by: "Ana", at: "2026-12-30T14:00:00.000Z" },
    { by: "Bob", at: "2026-12-30T14:01:00.000Z" },
  ]);
});

it.each([0, 61])("refuses a profile with %i days of notice", (noticeDays) => {
  const start = NEUTRAL_WORK_RULES.profileStart;
  expect(() => profileFigures(start, { ...start, noticeDays })).toThrow(
    expect.objectContaining({ code: "work_rules.invalid", params: { field: "noticeDays" } }),
  );
});

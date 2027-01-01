import { asc } from "drizzle-orm";
import { expect, it } from "vitest";
import { NEUTRAL_WORK_RULES, type RuleFigures } from "@waitron/country";
import { persons, withFoldedPersonKeys } from "@waitron/db";
import { seedBusinessDay } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { validateConfigurationBundle, type ConfigurationBundle } from "@waitron/provisioning";
import {
  beforeWaitron,
  contractRevisions,
  employmentTerms,
  employments,
  personLimits,
  ruleProfiles,
  ruleProfileVersions,
} from "@waitron/workforce";
import { ALL_MODULES } from "./modules.js";
import { practiceRequest, practiceVenue, setUpImporting } from "./testing/practice-export.js";
import { useTestProducer } from "./testing/test-producer.js";

useTestProducer();
const source = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
const target = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });

const figures: RuleFigures = {
  ...NEUTRAL_WORK_RULES.profileStart,
  maxExtraWeekMinutes: 0,
  maxDaysInRow: null,
};
const differences = {
  allowanceEnabled: true,
  noticeDays: 5,
  holidayExtraBasisPoints: 0,
  makeUpMonths: null,
};

/** A practice venue with one profile of two versions, and a contract of two terms for Ana and one
 * for the administrator, who is the person exporting. */
async function venueWithContracts() {
  const practice = await practiceVenue(source);
  const by = practice.administrator;
  const [ana] = await source.db
    .insert(persons)
    .values(withFoldedPersonKeys({ displayName: "Ana" }))
    .returning();
  const [profile] = await source.db
    .insert(ruleProfiles)
    .values({ name: "Kitchen", nameFolded: "kitchen", revision: 4 })
    .returning();
  const versions = await source.db
    .insert(ruleProfileVersions)
    .values([
      { profileId: profile!.id, startsOn: "2026-01-01", figures, createdByPersonId: by },
      {
        profileId: profile!.id,
        startsOn: "2026-06-01",
        figures: { ...figures, maxExtraWeekMinutes: null, maxDaysInRow: 1 },
        createdByPersonId: by,
      },
    ])
    .returning();
  const [hers, admins] = await source.db
    .insert(employments)
    .values(
      [ana!.id, by].map((personId) => ({
        personId,
        startDate: "2026-01-01",
      })),
    )
    .returning();
  const term = (employmentId: string, startsOn: string) => ({
    employmentId,
    startsOn,
    fullTime: true,
    minutesPerWeek: 2400,
    profileId: profile!.id,
    differences,
    createdByPersonId: by,
  });
  const terms = await source.db
    .insert(employmentTerms)
    .values([
      term(hers!.id, "2026-01-01"),
      {
        ...term(hers!.id, "2026-07-01"),
        fullTime: false,
        minutesPerWeek: 0,
        profileId: null,
        differences: {},
      },
      term(admins!.id, "2026-01-01"),
    ])
    .returning();
  await source.db.insert(contractRevisions).values({ personId: ana!.id, revision: 3 });
  const before = await source.db
    .insert(beforeWaitron)
    .values([
      { employmentId: hers!.id, createdByPersonId: by, createdAt: "2026-01-02T10:00:00.000Z" },
      {
        employmentId: hers!.id,
        countFrom: "2026-02-01",
        workedMinutes: 9600,
        holidayDays: 3,
        owedMinutes: 90,
        owedBy: "2026-05-31",
        createdByPersonId: by,
        createdAt: "2026-02-02T10:00:00.000Z",
      },
      { employmentId: admins!.id, workedMinutes: 60, createdByPersonId: by },
    ])
    .returning();
  const limits = await source.db
    .insert(personLimits)
    .values(
      [ana!.id, by].map((personId) => ({
        personId,
        kind: "works_only" as const,
        weekdays: [1, 5],
        startsAt: "22:00",
        endsAt: "05:00",
        fromDate: "2026-01-01",
        untilDate: "2026-01-31",
        createdByPersonId: by,
      })),
    )
    .returning();
  const bundle = await practice.exported();
  return {
    ...practice,
    profile: profile!,
    versions,
    contract: hers!,
    terms,
    before,
    limits,
    bundle,
  };
}

const byDay = (a: { startsOn: string }, b: { startsOn: string }) =>
  a.startsOn.localeCompare(b.startsOn);

it("keeps the hours but clears all dated pay by default, including the check flag", async () => {
  const { terms, exported, importInto } = await venueWithContracts();
  await source.db.update(employmentTerms).set({
    payUnit: "month",
    payAmount: 150000,
    paymentsPerYear: 14,
    extraHourPay: 1800,
    socialSecurityRate: 3150,
    payToCheck: true,
  });
  const bundle = await exported();
  expect(bundle.tables.employment_terms).toHaveLength(terms.length);
  for (const row of bundle.tables.employment_terms!)
    expect(row).toMatchObject({
      pay_unit: null,
      pay_amount: null,
      payments_per_year: null,
      extra_hour_pay: null,
      social_security_rate: null,
      pay_to_check: 0,
    });
  await setUpImporting(target, importInto(bundle));
  expect((await target.db.select().from(employmentTerms)).sort(byDay)).toEqual(
    terms.slice(0, 2).map((row) => ({ ...row, createdByPersonId: null })),
  );
});

it("brings profiles, their versions, contracts, their terms and limits, and not who typed them", async () => {
  const from = await venueWithContracts();
  await setUpImporting(target, from.importInto(from.bundle));

  const unnamed = <T extends { startsOn: string }>(rows: readonly T[]) =>
    rows.map((row) => ({ ...row, createdByPersonId: null })).sort(byDay);
  expect(await target.db.select().from(ruleProfiles)).toEqual([from.profile]);
  const versions = (await target.db.select().from(ruleProfileVersions)).sort(byDay);
  expect(versions).toEqual(unnamed(from.versions));
  expect(
    versions.map(({ figures: { maxExtraWeekMinutes, maxDaysInRow } }) => [
      maxExtraWeekMinutes,
      maxDaysInRow,
    ]),
  ).toEqual([
    [0, null],
    [null, 1],
  ]);
  // The exporting person's own contract stays behind, and its terms with it.
  expect(await target.db.select().from(employments)).toEqual([from.contract]);
  const terms = (await target.db.select().from(employmentTerms)).sort(byDay);
  expect(terms).toEqual(unnamed(from.terms.slice(0, 2)));
  expect(terms[0]!.differences).toEqual({
    allowanceEnabled: true,
    noticeDays: 5,
    holidayExtraBasisPoints: 0,
    makeUpMonths: null,
  });
  expect(await target.db.select().from(personLimits)).toEqual([
    { ...from.limits[0], createdByPersonId: null },
  ]);
  expect(await target.db.select().from(contractRevisions)).toEqual([]);
});

it("imports a returning employee but refuses two contracts covering the same day", async () => {
  const from = await venueWithContracts();
  const { bundle, contract } = from;
  const previous = {
    ...bundle.tables.employments!.find((row) => row.id === contract.id),
    id: crypto.randomUUID(),
    start_date: "2025-01-01",
    end_date: "2026-01-01",
  };
  const returning = {
    ...bundle,
    tables: {
      ...bundle.tables,
      employments: [...bundle.tables.employments!, previous],
      employment_terms: [
        ...bundle.tables.employment_terms!,
        {
          ...bundle.tables.employment_terms![0],
          id: crypto.randomUUID(),
          employment_id: previous.id,
          starts_on: previous.start_date,
        },
      ],
    },
  };
  expect(() => validateConfigurationBundle(returning, ALL_MODULES, bundle.modules)).toThrow(
    expect.objectContaining({
      code: "contract.overlaps",
      params: { startDate: "2025-01-01", endDate: "2026-01-01" },
    }),
  );

  previous.end_date = "2025-12-31";
  await setUpImporting(target, from.importInto(returning));
  const rows = await target.db.select().from(employments);
  expect(rows.map((row) => [row.personId, row.startDate]).sort()).toEqual([
    [contract.personId, "2025-01-01"],
    [contract.personId, "2026-01-01"],
  ]);
});

it("brings every save of what a contract had before Waitron, and no decision about its hours", async () => {
  const from = await venueWithContracts();
  for (const table of [
    "payroll_additions",
    "time_off_choices",
    "balance_corrections",
    "payroll_months",
  ])
    expect(from.bundle.tables).not.toHaveProperty(table);
  await setUpImporting(target, from.importInto(from.bundle));

  // The exporting person's own contract stays behind, and its row with it.
  expect(
    await target.db.select().from(beforeWaitron).orderBy(asc(beforeWaitron.createdAt)),
  ).toEqual(from.before.slice(0, 2).map((row) => ({ ...row, createdByPersonId: null })));
});

it("refuses a file whose profiles, terms or limits the box could not have written, naming the field", async () => {
  const { bundle } = await venueWithContracts();
  const check = (tables: ConfigurationBundle["tables"]) =>
    validateConfigurationBundle(
      { ...bundle, tables: { ...bundle.tables, ...tables } },
      ALL_MODULES,
      bundle.modules,
    );
  expect(() => check({})).not.toThrow();

  /** The file with its table's first row changed; `again` adds a changed copy under another id. */
  const edit = (table: string, change: Record<string, unknown>, again = false) => {
    const [first, ...rest] = bundle.tables[table]!;
    return {
      [table]: again
        ? [first!, { ...first, id: crypto.randomUUID(), ...change }, ...rest]
        : [{ ...first, ...change }, ...rest],
    };
  };
  for (const minutes of [0, 10080])
    expect(() => check(edit("employment_terms", { minutes_per_week: minutes }))).not.toThrow();
  expect(() => check(edit("employment_terms", { profile_id: null }))).not.toThrow();

  const monthly = { pay_unit: "month", pay_amount: 150000, payments_per_year: 14 };
  expect(() => check(edit("employment_terms", { ...monthly, pay_to_check: 1 }))).not.toThrow();

  const cases: [ConfigurationBundle["tables"], string][] = [
    [
      edit("rule_profile_versions", { figures: JSON.stringify({ ...figures, siesta: 1 }) }),
      "rule_profile_versions.siesta",
    ],
    [
      edit("rule_profile_versions", {
        figures: JSON.stringify({ ...figures, holidayDays: undefined }),
      }),
      "rule_profile_versions.holidayDays",
    ],
    [edit("rule_profile_versions", { figures }), "rule_profile_versions.figures"],
    [edit("rule_profile_versions", { figures: "{" }), "rule_profile_versions.figures"],
    [edit("employment_terms", { differences: '{"siesta":1}' }), "employment_terms.siesta"],
    [
      edit("employment_terms", { differences: '{"split":{"allowed":1}}' }),
      "employment_terms.split.allowed",
    ],
    [edit("rule_profile_versions", {}, true), "rule_profile_versions.starts_on"],
    [edit("employments", { end_date: "2025-01-01" }), "employments.end_date"],
    [{ employment_terms: [] }, "employment_terms.starts_on"],
    [edit("employment_terms", {}, true), "employment_terms.starts_on"],
    [
      edit("employment_terms", { employment_id: crypto.randomUUID() }),
      "employment_terms.employment_id",
    ],
    [edit("rule_profile_versions", { starts_on: "2026-2-5" }), "rule_profile_versions.starts_on"],
    [edit("employment_terms", { starts_on: "2026-12-30 " }, true), "employment_terms.starts_on"],
    [edit("employment_terms", { starts_on: "2025-12-31" }), "employment_terms.starts_on"],
    [edit("employment_terms", { starts_on: "2026-01-02" }), "employment_terms.starts_on"],
    [edit("employment_terms", { pay_to_check: 1 }), "employment_terms.pay_to_check"],
    [
      edit("employment_terms", { pay_unit: "hour", pay_amount: 1500, pay_to_check: 1 }),
      "employment_terms.pay_to_check",
    ],
    [edit("employment_terms", { ...monthly, pay_to_check: 2 }), "employment_terms.pay_to_check"],
    [edit("employment_terms", { ...monthly, payments_per_year: 11 }), "employment_terms.pay"],
    [edit("employment_terms", { ...monthly, pay_amount: 0 }), "employment_terms.pay"],
    [edit("employment_terms", { ...monthly, extra_hour_pay: -1 }), "employment_terms.pay"],
    [edit("employment_terms", { ...monthly, social_security_rate: 10001 }), "employment_terms.pay"],
    [edit("employment_terms", { pay_amount: 150000 }), "employment_terms.pay"],
    [edit("employment_terms", { full_time: 2 }), "employment_terms.full_time"],
    [edit("employment_terms", { full_time: true }), "employment_terms.full_time"],
    [edit("employment_terms", { minutes_per_week: 1200.5 }), "employment_terms.minutes_per_week"],
    [edit("employment_terms", { minutes_per_week: "1200.5" }), "employment_terms.minutes_per_week"],
    [edit("employment_terms", { minutes_per_week: -1 }), "employment_terms.minutes_per_week"],
    [edit("employment_terms", { minutes_per_week: 10081 }), "employment_terms.minutes_per_week"],
    [edit("employment_terms", { profile_id: crypto.randomUUID() }), "employment_terms.profile_id"],
    [
      edit("rule_profile_versions", { profile_id: crypto.randomUUID() }),
      "rule_profile_versions.profile_id",
    ],
    [
      edit("rule_profiles", { name: "Bar", name_folded: "bar" }, true),
      "rule_profile_versions.profile_id",
    ],
    [edit("rule_profiles", { revision: 0 }), "rule_profiles.revision"],
    [edit("rule_profiles", { revision: 1.5 }), "rule_profiles.revision"],
    [edit("rule_profiles", { name: "", name_folded: "" }), "rule_profiles.name"],
    [edit("rule_profiles", { name: "Kitchen " }), "rule_profiles.name"],
    [edit("rule_profiles", { name_folded: "other" }), "rule_profiles.name_folded"],
    [
      edit("rule_profiles", { name: "KITCHEN", name_folded: "kitchen" }, true),
      "rule_profiles.name_folded",
    ],
    [edit("person_limits", { kind: "never" }), "person_limits.kind"],
    [edit("person_limits", { weekdays: "[7]" }), "person_limits.weekdays"],
    [edit("person_limits", { weekdays: "[5,1]" }), "person_limits.weekdays"],
    [edit("person_limits", { weekdays: "[" }), "person_limits.weekdays"],
    [edit("person_limits", { starts_at: null }), "person_limits.starts_at"],
    [edit("person_limits", { ends_at: "05:05" }), "person_limits.ends_at"],
    [edit("person_limits", { ends_at: "22:00" }), "person_limits.ends_at"],
    [edit("person_limits", { from_date: "2026-1-1" }), "person_limits.from_date"],
    [edit("person_limits", { until_date: "2025-12-31" }), "person_limits.until_date"],
  ];
  for (const [index, [tables, field]] of cases.entries())
    expect
      .soft(() => check(tables), `case ${index}: ${field}`)
      .toThrow(expect.objectContaining({ code: "setup.request_invalid", params: { field } }));
});

it("brings a limit that a changeover moved since then would cut, with the same values", async () => {
  const { limits, exported, importInto } = await venueWithContracts();
  await seedBusinessDay(source.db, { dayCutover: "04:00" });
  const bundle = await exported();
  expect(bundle.venue.dayCutover).toMatch(/^04:00/);
  await setUpImporting(target, importInto(bundle), { ...practiceRequest(), dayCutover: "04:00" });
  expect(await target.db.select().from(personLimits)).toEqual([
    { ...limits[0], startsAt: "22:00", endsAt: "05:00", createdByPersonId: null },
  ]);
});

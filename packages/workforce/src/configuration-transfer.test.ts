import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { NEUTRAL_WORK_RULES } from "@waitron/country";
import { CORE_MIGRATIONS, withTransaction } from "@waitron/db";
import { seedVenue } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedPerson } from "../test/fixtures.js";
import { WORKFORCE_CONFIGURATION_TRANSFER } from "./configuration-transfer.js";
import { WORKFORCE_MIGRATIONS } from "./migrations.js";
import { beforeWaitron, employments, employmentTerms } from "./schema/index.js";

type Row = Record<string, unknown>;
const { validate, afterImport } = WORKFORCE_CONFIGURATION_TRANSFER;
const suite = useVenueDb({ migrations: [CORE_MIGRATIONS, WORKFORCE_MIGRATIONS] });

/** One person's two contracts, the first with a rule profile and hours from before Waitron. */
const file = {
  rule_profiles: [{ id: "bar", name: "Bar", name_folded: "bar", revision: 1 }],
  rule_profile_versions: [
    {
      profile_id: "bar",
      starts_on: "2026-01-01",
      figures: JSON.stringify(NEUTRAL_WORK_RULES.profileStart),
    },
  ],
  employments: [
    { id: "first", person_id: "ana", start_date: "2026-01-01", end_date: "2026-05-31" },
    { id: "second", person_id: "ana", start_date: "2026-06-01", end_date: null },
  ],
  employment_terms: [
    ["first", "2026-01-01", "bar"],
    ["second", "2026-06-01", null],
  ].map(([employment_id, starts_on, profile_id]) => ({
    employment_id,
    starts_on,
    profile_id,
    full_time: 1,
    minutes_per_week: 2400,
    differences: "{}",
    pay_unit: null,
    pay_amount: null,
    payments_per_year: null,
    extra_hour_pay: null,
    social_security_rate: null,
    pay_to_check: 0,
  })),
  before_waitron: [
    {
      employment_id: "first",
      count_from: "2026-02-01",
      worked_minutes: 9600,
      holiday_days: 3,
      owed_minutes: 90,
      owed_by: "2026-05-31",
    },
  ],
} satisfies Record<string, Row[]>;

const before = (change: Row) => () =>
  validate({ ...file, before_waitron: [{ ...file.before_waitron[0]!, ...change }] });

it("takes what a contract had before Waitron, also with figures empty or 0", () => {
  expect(before({})).not.toThrow();
  const none = { count_from: null, worked_minutes: null, holiday_days: null };
  expect(before({ ...none, owed_minutes: null, owed_by: null })).not.toThrow();
  const zero = { worked_minutes: 0, holiday_days: 0, owed_minutes: 0, owed_by: null };
  expect(before(zero)).not.toThrow();
});

it.each<[string, Row]>([
  ["employment_id", { employment_id: "third" }],
  ["count_from", { count_from: "2026-02-30" }],
  ["worked_minutes", { worked_minutes: 0.5 }],
  ["worked_minutes", { worked_minutes: -1 }],
  ["holiday_days", { holiday_days: "3" }],
  ["owed_minutes", { owed_minutes: 1.5 }],
  ["owed_by", { owed_by: "2026-5-31" }],
  ["owed_by", { owed_by: null }],
  ["owed_by", { owed_minutes: 0 }],
])("refuses a wrong %s from before Waitron: %j", (column, change) => {
  expect(before(change)).toThrow(
    expect.objectContaining({
      code: "setup.request_invalid",
      params: { field: `before_waitron.${column}` },
    }),
  );
});

it("refuses one person's contracts that cover the same day", () => {
  const [first, second] = file.employments;
  const employments = [{ ...first!, end_date: "2026-06-01" }, second!];
  expect(() => validate({ ...file, employments })).toThrow(
    expect.objectContaining({
      code: "contract.overlaps",
      params: { startDate: "2026-01-01", endDate: "2026-06-01" },
    }),
  );
});

it("drops the terms and figures of a contract that stayed behind, and keeps the others", async () => {
  await seedVenue(suite.db);
  const [contract] = await suite.db
    .insert(employments)
    .values({ personId: await seedPerson(suite.db), startDate: "2026-01-01" })
    .returning();
  const contracts = [contract!.id, crypto.randomUUID()];
  const terms = { startsOn: "2026-01-01", fullTime: true, minutesPerWeek: 2400 };
  // Commits only when no row is left without its contract.
  await withTransaction(suite.db, async (tx) => {
    await tx.run(sql`pragma defer_foreign_keys = on`);
    for (const employmentId of contracts) {
      await tx.insert(employmentTerms).values({ employmentId, ...terms });
      await tx.insert(beforeWaitron).values({ employmentId, workedMinutes: 60 });
    }
    await afterImport(tx, new Date("2026-12-31T12:00:00Z"));
  });
  for (const table of [employmentTerms, beforeWaitron]) {
    const rows = await suite.db.select().from(table);
    expect(rows.map(({ employmentId }) => employmentId)).toEqual([contract!.id]);
  }
});

const limit = {
  kind: "cannot",
  weekdays: "[2]",
  starts_at: null,
  ends_at: null,
  from_date: null,
  until_date: null,
};
const terms = (change: Row): Record<string, Row[]> => ({
  employment_terms: [file.employment_terms[0]!, { ...file.employment_terms[1]!, ...change }],
});

it.each<[string, Record<string, Row[]>]>([
  [
    "employments.start_date",
    { employments: [{ ...file.employments[0]!, start_date: "2026-02-30" }, file.employments[1]!] },
  ],
  [
    "employments.end_date",
    { employments: [{ ...file.employments[0]!, end_date: "2026-06-31" }, file.employments[1]!] },
  ],
  ["employment_terms.differences", terms({ differences: ["{}"] })],
  ["employment_terms.starts_on", terms({ starts_on: "2026-06-02" })],
  ["employment_terms.pay", terms({ pay_unit: "year", pay_amount: 2_000_000.5 })],
  ["employment_terms.pay", terms({ extra_hour_pay: 1500 })],
  ["person_limits.until_date", { person_limits: [limit, { ...limit, until_date: "2026-02-30" }] }],
])("refuses a wrong %s, naming it", (field, tables) => {
  expect(() => validate({ ...file, ...tables })).toThrow(
    expect.objectContaining({ code: "setup.request_invalid", params: { field } }),
  );
});

it("takes a yearly wage still to check, and a limit for some hours of a day", () => {
  const yearly = terms({ pay_unit: "year", pay_amount: 2_000_000, pay_to_check: 1 });
  const evening = { ...limit, starts_at: "19:00", ends_at: "23:00" };
  expect(() => validate({ ...file, ...yearly, person_limits: [limit, evening] })).not.toThrow();
});

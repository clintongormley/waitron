import { sql } from "drizzle-orm";
import { check, index, uniqueIndex } from "drizzle-orm/sqlite-core";
import type { RuleFigures } from "@waitron/country";
import {
  count,
  day,
  enumCheck,
  enumText,
  money,
  rate,
  flag,
  id,
  json,
  label,
  newId,
  nowIso,
  table,
  tsString,
} from "@waitron/db";
import { persons } from "@waitron/identity";
import type { RuleDifferences } from "../work-rules.js";
import { employments } from "./employments.js";

/** On terms and profile versions, this and `created_at` say who last changed the values, and when. */
export const createdByPersonId = () =>
  id("created_by_person_id").references(() => persons.id, { onDelete: "restrict" });
export const createdAt = () => tsString("created_at").notNull().$defaultFn(nowIso);

/** A named set of contract and rota rules. Its figures are in its dated versions. */
export const ruleProfiles = table(
  "rule_profiles",
  {
    id: id("id").primaryKey().$defaultFn(newId),
    name: label("name").notNull(),
    /** `foldForUniqueness(name)`: SQLite's own lower() leaves accented capitals unchanged. */
    nameFolded: label("name_folded").notNull(),
    revision: count("revision").notNull().default(1),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("rule_profiles_name_folded_uq").on(t.nameFolded),
    check(
      "rule_profiles_revision_ck",
      sql`typeof(${t.revision}) = 'integer' and ${t.revision} >= 1`,
    ),
  ],
);

export const ruleProfileVersions = table(
  "rule_profile_versions",
  {
    id: id("id").primaryKey().$defaultFn(newId),
    profileId: id("profile_id")
      .notNull()
      .references(() => ruleProfiles.id, { onDelete: "restrict" }),
    startsOn: day("starts_on").notNull(),
    figures: json<RuleFigures>("figures").notNull(),
    createdByPersonId: createdByPersonId(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("rule_profile_versions_day_uq").on(t.profileId, t.startsOn)],
);

/** What a contract says from one day until its next row. */
export const employmentTerms = table(
  "employment_terms",
  {
    id: id("id").primaryKey().$defaultFn(newId),
    employmentId: id("employment_id")
      .notNull()
      .references(() => employments.id, { onDelete: "restrict" }),
    startsOn: day("starts_on").notNull(),
    fullTime: flag("full_time").notNull(),
    minutesPerWeek: count("minutes_per_week").notNull(),
    profileId: id("profile_id").references(() => ruleProfiles.id, { onDelete: "restrict" }),
    payUnit: enumText("pay_unit", ["hour", "month", "year"]),
    payAmount: money("pay_amount"),
    paymentsPerYear: count("payments_per_year"),
    extraHourPay: money("extra_hour_pay"),
    socialSecurityRate: rate("social_security_rate"),
    payToCheck: flag("pay_to_check").notNull().default(false),
    differences: json<RuleDifferences>("differences").notNull().default({}),
    createdByPersonId: createdByPersonId(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("employment_terms_day_uq").on(t.employmentId, t.startsOn),
    index("employment_terms_profile_idx").on(t.profileId),
    check(
      "employment_terms_minutes_ck",
      sql`typeof(${t.minutesPerWeek}) = 'integer' and ${t.minutesPerWeek} between 0 and 10080`,
    ),
    check("employment_terms_unit_ck", enumCheck(t.payUnit)),
    check(
      "employment_terms_pay_ck",
      sql`(${t.payUnit} is null and ${t.payAmount} is null) or
      (${t.payUnit} is not null and typeof(${t.payAmount}) = 'integer' and ${t.payAmount} > 0)`,
    ),
    check(
      "employment_terms_payments_ck",
      sql`case when ${t.payUnit} = 'month'
      then typeof(${t.paymentsPerYear}) = 'integer' and ${t.paymentsPerYear} between 12 and 16
      else ${t.paymentsPerYear} is null end`,
    ),
    check(
      "employment_terms_extras_ck",
      sql`${t.payAmount} is not null or
      (${t.extraHourPay} is null and ${t.socialSecurityRate} is null)`,
    ),
    check(
      "employment_terms_rate_ck",
      sql`${t.socialSecurityRate} is null or
      (typeof(${t.socialSecurityRate}) = 'integer' and ${t.socialSecurityRate} between 0 and 10000)`,
    ),
    check(
      "employment_terms_extra_hour_ck",
      sql`${t.extraHourPay} is null or
      (typeof(${t.extraHourPay}) = 'integer' and ${t.extraHourPay} >= 0)`,
    ),
  ],
);

/** Counts the saves of a person's contracts and limits, so that two people's saves clash. */
export const contractRevisions = table(
  "contract_revisions",
  {
    personId: id("person_id")
      .primaryKey()
      .references(() => persons.id, { onDelete: "restrict" }),
    revision: count("revision").notNull(),
  },
  (t) => [
    check(
      "contract_revisions_revision_ck",
      sql`typeof(${t.revision}) = 'integer' and ${t.revision} >= 1`,
    ),
  ],
);

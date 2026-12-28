import { sql } from "drizzle-orm";
import { check, foreignKey, index } from "drizzle-orm/sqlite-core";
import { count, id, label, newId, nowIso, table, tsString } from "../columns.js";
import { persons } from "./persons.js";

export const accountActions = table(
  "account_actions",
  {
    id: id("id").primaryKey().$defaultFn(newId),
    personId: id("person_id").notNull(),
    purpose: label("purpose").notNull(),
    codeHash: label("code_hash").notNull(),
    codeExpiresAt: tsString("code_expires_at").notNull(),
    codeAttempts: count("code_attempts").notNull().default(0),
    createdAt: tsString("created_at").notNull().$defaultFn(nowIso),
    expiresAt: tsString("expires_at").notNull(),
    usedAt: tsString("used_at"),
  },
  (t) => [
    foreignKey({
      columns: [t.personId],
      foreignColumns: [persons.id],
      name: "account_actions_person_fk",
    }).onDelete("restrict"),
    index("account_actions_person_idx").on(t.personId, t.purpose),
    check(
      "account_actions_purpose_ck",
      sql`${t.purpose} in ('invitation', 'password_reset', 'email_change', 'pin_recovery', 'sign_in')`,
    ),
    check("account_actions_code_hash_ck", sql`length(${t.codeHash}) = 64`),
    check("account_actions_code_attempts_ck", sql`${t.codeAttempts} >= 0`),
    check("account_actions_expiry_ck", sql`${t.expiresAt} > ${t.createdAt}`),
  ],
);

export const passwordResetAttempts = table(
  "password_reset_attempts",
  {
    emailDigest: label("email_digest").primaryKey().notNull(),
    count: count("count").notNull(),
    expiresAt: tsString("expires_at").notNull(),
  },
  (t) => [
    index("password_reset_attempts_expiry_idx").on(t.expiresAt),
    check("password_reset_attempts_email_digest_ck", sql`length(${t.emailDigest}) = 64`),
    check("password_reset_attempts_count_ck", sql`${t.count} > 0`),
  ],
);

import { sql } from "drizzle-orm";
import { check } from "drizzle-orm/sqlite-core";
import { count, label, now, table, ts } from "./columns.js";

/**
 * The environment this database was stamped for — one row, `id` pinned to 1 by
 * `deployment_singleton_ck`. It belongs to the DATABASE, not to a node: one database per environment
 * (CLAUDE.md §5), whichever node reads it. A node's own role is in its `node.db`.
 */
export const deployment = table(
  "deployment",
  {
    id: count("id").primaryKey(),
    environment: label("environment").notNull(),
    /** `demo` or `prepare`; null for a live venue, or where nothing recorded the mode. */
    practice: label("practice"),
    stampedAt: ts("stamped_at").notNull().$defaultFn(now),
  },
  (t) => [
    check("deployment_singleton_ck", sql`${t.id} = 1`),
    check("deployment_environment_ck", sql`${t.environment} in ('production', 'preproduction')`),
    check(
      "deployment_practice_ck",
      sql`${t.practice} is null or (${t.practice} in ('demo', 'prepare') and ${t.environment} = 'preproduction')`,
    ),
  ],
);

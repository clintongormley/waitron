import { fileURLToPath } from "node:url";
import { appendOnlyTablesIn } from "@waitron/sync-enrolment";
import { BOOKINGS_CLASSIFICATION } from "./classification.js";

export const BOOKINGS_MIGRATIONS = {
  migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)),
  migrationsTable: "__drizzle_migrations_bookings",
  appendOnlyTables: appendOnlyTablesIn(BOOKINGS_CLASSIFICATION),
} as const;

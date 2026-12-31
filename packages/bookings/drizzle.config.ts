import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "sqlite",
  // Named files, not a directory glob: see @waitron/db's drizzle.config.ts.
  schema: [
    "./src/schema/bookings.ts",
    "./src/schema/booking-advances.ts",
    "./src/schema/booking-profiles.ts",
    "./src/schema/booking-paint.ts",
  ],
  out: "./drizzle",
  migrations: { table: "__drizzle_migrations_bookings" },
});

import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { CORE_MIGRATIONS } from "../migrations.js";
import { captureError, engineErrorMessage } from "../testing/errors.js";
import { useVenueDb } from "../testing/venue-db.js";
import { withTransaction } from "../tenancy.js";
import { newId } from "./columns.js";

describe("starter device profiles", () => {
  const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });
  const timestamp = "2026-12-01T10:00:00.000Z";

  const insert = (name: string, starter: string, retiredAt: string | null = null) =>
    withTransaction(suite.db, (tx) =>
      tx.execute(sql`
        insert into device_profiles (id, name, form_factor, starter, created_at, updated_at, retired_at)
        values (${newId()}, ${name}, 'pos', ${starter}, ${timestamp}, ${timestamp}, ${retiredAt})
        returning name, form_factor, starter
      `),
    );

  it("lets a retired Counter coexist with the one live Counter", async () => {
    await expect(insert("Counter", "counter")).resolves.toMatchObject({
      rows: [{ name: "Counter", form_factor: "pos", starter: "counter" }],
    });
    await expect(insert("Old Counter", "counter", timestamp)).resolves.toMatchObject({
      rows: [{ name: "Old Counter", form_factor: "pos", starter: "counter" }],
    });
    const error = await captureError(() => insert("Other Counter", "counter"));
    expect(engineErrorMessage(error)).toContain(
      "UNIQUE constraint failed: device_profiles.starter",
    );
  });

  it("admits only named starter marks", async () => {
    const error = await captureError(() => insert("Runner", "runner"));
    expect(engineErrorMessage(error)).toContain("device_profiles_starter_ck");
  });
});

describe("stored device profile form factors", () => {
  const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });

  it.each(["till", "phone-portrait", "tablet-landscape"])(
    "refuses the retired %s value",
    async (formFactor) => {
      const timestamp = "2026-12-01T10:00:00.000Z";
      const error = await captureError(() =>
        withTransaction(suite.db, (tx) =>
          tx.execute(sql`
          insert into device_profiles (id, name, form_factor, created_at, updated_at)
          values (${newId()}, 'Retired kind', ${formFactor}, ${timestamp}, ${timestamp})
        `),
        ),
      );
      expect(engineErrorMessage(error)).toContain("device_profiles_form_factor_ck");
    },
  );
});

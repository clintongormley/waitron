import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { describe, expect, it } from "vitest";
import { loadKeyRing } from "@waitron/credentials";
import { seedVenue } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";

import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { readBoxEmailContext } from "./box-alert-email.js";

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
const ring = loadKeyRing({
  WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 9).toString("base64"),
  WAITRON_CREDENTIALS_KEY_VERSION: "1",
});

describe("readBoxEmailContext", () => {
  it("reads the venue's name, the managers and the settings", async () => {
    await seedVenue(suite.db, {
      name: "Corner Bistro",
      invoiceLocales: ["en-GB"],
    });
    const [admin] = await seedPersons(suite.db, {
      displayName: "Admin",
      role: "admin",
      email: "admin@example.test",
    });
    const deps = { ring, venueLanguage: "en" as const };

    await expect(readBoxEmailContext(suite.db, { ...deps, practiceMode: false })).resolves.toEqual({
      venue: "Corner Bistro",
      recipients: [{ personId: admin!.id, email: "admin@example.test", language: "en" }],
      delivery: { mode: "unconfigured" },
    });
    const practice = await readBoxEmailContext(suite.db, { ...deps, practiceMode: true });
    expect(practice.delivery.mode).toBe("local_capture");
  });
});

it("keeps a Galician preference for direct alerts", async () => {
  await seedVenue(suite.db, { name: "Corner Bistro" });
  await seedPersons(suite.db, {
    displayName: "Admin",
    role: "admin",
    email: "admin@example.test",
    locale: "gl-ES",
  });
  const context = await readBoxEmailContext(suite.db, {
    ring,
    venueLanguage: "es",
    practiceMode: true,
  });
  expect(context.recipients[0]).toMatchObject({ localLanguage: "gl-ES" });
});

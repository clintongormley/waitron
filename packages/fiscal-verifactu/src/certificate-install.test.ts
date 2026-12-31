import { withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { seedTaxpayerNodeSif } from "../test/fixtures.js";
import { TEST_MIGRATIONS } from "../test/migrations.js";
import { venueTimeZone } from "./certificate-install.js";

const suite = useVenueDb({ migrations: TEST_MIGRATIONS, timeoutMs: 120_000 });

describe("venueTimeZone", () => {
  it("reads the venue's zone, and UTC with no venue row or an unknown zone", async () => {
    const read = () => withTransaction(suite.db, (tx) => venueTimeZone(tx));
    expect(await read()).toBe("UTC");
    await seedTaxpayerNodeSif(suite.db);
    expect(await read()).toBe("Europe/Madrid");
    await suite.db.execute(
      sql`update settings set doc = json_set(doc, '$.timeZone', 'Mars/Olympus') where module = 'business_day'`,
    );
    expect(await read()).toBe("UTC");
  });
});

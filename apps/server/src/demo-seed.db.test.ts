/**
 * The wizard's Demo path on a real database: the server's `provisionVenue` with a Demo-shaped
 * venue, then `seedInstalledDemo`, which the setup route runs next.
 */

import { savedSubmissionCounts } from "@waitron/fiscal-verifactu/test/write-path-fixtures.js";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";
import { withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { readContentLanguages } from "@waitron/menu";
import { getCountryPack } from "@waitron/country-packs";
import { DEMO_BASELINE_FIXTURE_ROOTS } from "@waitron/country-packs/demo/testing";
import { hashPassword, hashPin } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { parseModuleConfig } from "@waitron/module";
import { readPaymentsSettings } from "@waitron/payments";
import type { VenueRequest } from "@waitron/provisioning";
import { readFilingOverview } from "@waitron/fiscal-verifactu/src/filing-overview.js";
import { seedInstalledDemo } from "./demo-seed.js";
import { ALL_MODULES } from "./modules.js";
import { provisionAllocatedTestVenue as provisionVenue } from "./testing/allocated-provision.js";
import { venueModuleConfig } from "./provision.js";

afterEach(() => {
  vi.unstubAllEnvs();
});
const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });

it("provisions Spain's demo business and files its practice sales under the demo tax ID", async () => {
  const identity = getCountryPack("ES")!.demo!;
  const venue: VenueRequest = {
    country: "ES",
    taxId: identity.taxId,
    legalName: identity.legalName,
    name: identity.venueName,
    fiscalTerritory: "ES-common",
    invoiceLocales: ["es-ES"],
    addressLine1: "1 Main Street",
    addressLine2: null,
    postalCode: "28013",
    city: "Madrid",
    province: "Madrid",
    timeZone: "Europe/Madrid",
    dayCutover: "04:00",
    seriesCode: "S",
    correctiveSeriesCode: "SR",
    admin: {
      displayName: "Administrator",
      pinHash: hashPin("1234"),
      passwordHash: hashPassword("dashPass123"),
      email: "owner@example.test",
    },
  };
  const stateDir = await mkdtemp(join(tmpdir(), "waitron-demo-seed-"));
  try {
    const result = await provisionVenue(
      {
        ownerDb: suite.db,
        moduleConfig: venueModuleConfig(parseModuleConfig({}, ALL_MODULES), "ES-common"),
        database: "venue",
        stateDir,
      },
      { environment: "preproduction", venue },
    );

    await seedInstalledDemo(suite.db, result, venue);

    const { rows: departments } = await suite.db.execute<{ trading_name: string }>(
      sql`select trading_name from departments order by trading_name`,
    );
    const { rows: sales } = await suite.db.execute<{ n: number }>(
      sql`select count(*) as n from sales`,
    );
    const { rows: records } = await suite.db.execute<{ issuer: string; n: number }>(
      sql`select id_emisor_factura as issuer, count(*) as n from verifactu_records group by id_emisor_factura`,
    );
    expect(departments.map((d) => d.trading_name)).toEqual(["Bar Casa Delgado", "Deli Delgado"]);
    expect(sales[0]!.n).toBeGreaterThan(0);
    expect(records).toEqual([{ issuer: "B00000000", n: sales[0]!.n }]);
    const report = await withTransaction(suite.db, (tx) =>
      readFilingOverview(tx, { nodeId: result.nodeId, limit: 200, practice: true }),
    );
    expect(report.progress.counts).toMatchObject({ aceptado: sales[0]!.n, pendiente: 0 });
    expect(savedSubmissionCounts(suite.db)).toEqual([{ state: "pendiente", n: sales[0]!.n }]);
    expect((await readPaymentsSettings(suite.db)).doc.tipsEnabled).toBe(true);
  } finally {
    await rm(stateDir, { recursive: true, force: true });
  }
});

it("names a Barcelona demo's dishes in Spanish for a Spanish-speaking admin, with Catalan the content default", async () => {
  const expected = JSON.parse(
    await readFile(
      new URL("plain-names.json", DEMO_BASELINE_FIXTURE_ROOTS["casa-delgado-es"]),
      "utf8",
    ),
  ) as {
    products: Record<string, { customerEnglish: string; staff: Record<"en" | "es", string> }>;
  };
  const salad = Object.values(expected.products).find(
    (product) => product.customerEnglish === "Mixed salad",
  )!;
  const identity = getCountryPack("ES")!.demo!;
  const venue: VenueRequest = {
    country: "ES",
    taxId: identity.taxId,
    legalName: identity.legalName,
    name: identity.venueName,
    fiscalTerritory: "ES-common",
    invoiceLocales: ["ca-ES"],
    addressLine1: "Carrer Major 1",
    addressLine2: null,
    postalCode: "08001",
    city: "Barcelona",
    province: "Barcelona",
    timeZone: "Europe/Madrid",
    dayCutover: "04:00",
    seriesCode: "S",
    correctiveSeriesCode: "SR",
    admin: {
      displayName: "Administrator",
      pinHash: hashPin("1234"),
      passwordHash: hashPassword("dashPass123"),
      email: "owner@example.test",
      locale: "es-ES",
    },
  };
  const stateDir = await mkdtemp(join(tmpdir(), "waitron-demo-seed-"));
  try {
    const result = await provisionVenue(
      {
        ownerDb: suite.db,
        moduleConfig: venueModuleConfig(parseModuleConfig({}, ALL_MODULES), "ES-common"),
        database: "venue",
        stateDir,
      },
      { environment: "preproduction", venue },
    );

    await seedInstalledDemo(suite.db, result, venue);

    const { rows: products } = await suite.db.execute<{ name: string }>(
      sql`select name from products where json_extract(customer_name, '$.en') = ${salad.customerEnglish}`,
    );
    const languages = await withTransaction(suite.db, (tx) => readContentLanguages(tx, "es"));
    expect(products.map((p) => p.name)).toEqual([salad.staff.es]);
    expect(languages.defaultLanguage).toBe("ca");
  } finally {
    await rm(stateDir, { recursive: true, force: true });
  }
});

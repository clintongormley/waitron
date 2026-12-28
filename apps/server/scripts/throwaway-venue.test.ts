import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getCountryPack } from "@waitron/country-packs";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { planVenue, type VenueRequest } from "@waitron/provisioning";
import { ALL_MODULES } from "../src/modules.js";
import { applyDevelopmentVenue } from "./throwaway-venue.js";

beforeEach(() => vi.useFakeTimers({ now: new Date("2026-10-16T11:40:00Z"), toFake: ["Date"] }));
afterEach(() => vi.useRealTimers());

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });

function request(identity: { taxId: string; legalName: string }): VenueRequest {
  return {
    country: "ES",
    ...identity,
    name: "Casa Real",
    fiscalTerritory: "ES-common",
    invoiceLocales: ["es-ES"],
    addressLine1: "Calle Mayor 1",
    addressLine2: null,
    postalCode: "28013",
    city: "Madrid",
    province: "Madrid",
    timeZone: "Europe/Madrid",
    dayCutover: "05:00",
    seriesCode: "A",
    fullSeriesCode: "FF",
    correctiveSeriesCode: "R",
    admin: {
      displayName: "Admin",
      pinHash: "pin-hash",
      passwordHash: "password-hash",
      email: "admin@example.test",
    },
  };
}

function facts() {
  return {
    taxpayer: suite.db.all(sql`select * from taxpayer`),
    deployment: suite.db.all(sql`select * from deployment`),
    allocations: suite.db.all(sql`select * from verifactu_identities where event_key is not null`),
    sif: suite.db.all(sql`select * from verifactu_identities`),
    series: suite.db.all(sql`select * from invoice_series`),
  };
}

const real = { taxId: "B12345674", legalName: "Real Restaurant S.L." };
const santet = { taxId: getCountryPack("ES")!.demo!.taxId, legalName: "SANTET DELI CO S.L." };

describe("applyDevelopmentVenue", () => {
  it.each([real, santet])("provisions any taxpayer in preproduction: %j", async (identity) => {
    const venue = await applyDevelopmentVenue(
      planVenue(request(identity), ALL_MODULES),
      { db: suite.db, modules: ALL_MODULES },
      { WAITRON_ENV: "dev" },
    );
    expect(suite.db.all(sql`select numero_instalacion, node_id from verifactu_identities`)).toEqual(
      [{ numero_instalacion: "0CNNW", node_id: venue.nodeId }],
    );
    expect(
      suite.db.all(
        sql`select nif as taxpayer_nif, environment from verifactu_identities where event_key is not null`,
      ),
    ).toEqual([{ taxpayer_nif: identity.taxId, environment: "preproduction" }]);
    expect(suite.db.all(sql`select code, purpose from invoice_series order by code`)).toEqual([
      { code: "A-0CNNW", purpose: "standard" },
      { code: "FF-0CNNW", purpose: "full" },
      { code: "FR-0CNNW", purpose: "full_corrective" },
      { code: "R-0CNNW", purpose: "corrective" },
    ]);
    expect(suite.db.all(sql`select tax_id, legal_name from taxpayer`)).toEqual([
      { tax_id: identity.taxId, legal_name: identity.legalName },
    ]);
    expect(suite.db.all(sql`select environment, practice from deployment`)).toEqual([
      { environment: "preproduction", practice: "demo" },
    ]);
  });

  it("refuses production before writing anything", async () => {
    const before = facts();
    await expect(
      applyDevelopmentVenue(
        planVenue(request(real), ALL_MODULES),
        { db: suite.db, modules: ALL_MODULES },
        { WAITRON_ENV: "production" },
      ),
    ).rejects.toMatchObject({
      code: "sif.throwaway_allocation_refused",
      params: { environment: "production" },
    });
    expect(facts()).toEqual(before);
  });

  it("refuses production with no module offering a throwaway allocation, before writing anything", async () => {
    const modules = ALL_MODULES.filter((module) => module.name !== "fiscal-verifactu");
    const before = facts();
    await expect(
      applyDevelopmentVenue(
        planVenue(request(real), modules),
        { db: suite.db, modules },
        { WAITRON_ENV: "production" },
      ),
    ).rejects.toMatchObject({
      code: "sif.throwaway_allocation_refused",
      params: { environment: "production" },
    });
    expect(facts()).toEqual(before);
  });

  it("refuses two modules offering a throwaway allocation before writing anything", async () => {
    const fiscal = ALL_MODULES.find((module) => module.name === "fiscal-verifactu")!;
    const modules = [...ALL_MODULES, { ...fiscal, name: "fiscal-twin" }];
    const before = facts();
    await expect(
      applyDevelopmentVenue(
        planVenue(request(real), ALL_MODULES),
        { db: suite.db, modules },
        { WAITRON_ENV: "dev" },
      ),
    ).rejects.toMatchObject({
      code: "module.throwaway_allocation_ambiguous",
      params: { candidates: ["fiscal-verifactu", "fiscal-twin"] },
    });
    expect(facts()).toEqual(before);
  });

  it("refuses a plan with no taxpayer with a named error, before writing anything", async () => {
    const actions = planVenue(request(real), ALL_MODULES).filter(
      (action) => action.kind !== "ensure-taxpayer",
    );
    const before = facts();
    await expect(
      applyDevelopmentVenue(
        actions,
        { db: suite.db, modules: ALL_MODULES },
        { WAITRON_ENV: "dev" },
      ),
    ).rejects.toMatchObject({ code: "setup.request_invalid", params: { field: "taxId" } });
    expect(facts()).toEqual(before);
  });

  it("leaves the shipped module list untouched", async () => {
    const fiscal = () => ALL_MODULES.find((module) => module.name === "fiscal-verifactu")!;
    const operations = fiscal().operations;
    await applyDevelopmentVenue(
      planVenue(request(real), ALL_MODULES),
      { db: suite.db, modules: ALL_MODULES },
      { WAITRON_ENV: "dev" },
    );
    expect(fiscal().operations).toBe(operations);
  });
});

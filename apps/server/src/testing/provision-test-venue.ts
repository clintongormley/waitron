import type { Database } from "@waitron/db";
import { planVenue, type VenueRequest, type VenueResult } from "@waitron/provisioning";
import { applyHistoricalTestVenue } from "@waitron/provisioning/testing/allocated-venue";
import { ALL_MODULES } from "../modules.js";

type Admin = VenueRequest["admin"];
type VenueOverrides = Partial<Omit<VenueRequest, "admin">> & {
  taxId: VenueRequest["taxId"];
  admin: Partial<Admin> & Pick<Admin, "pinHash" | "passwordHash">;
};

/**
 * Seed an existing fiscal identity in the caller's open database. The caller handles resets.
 * For a signed first allocation in a venue directory, see apps/server/scripts/testing/venue.ts.
 */
export function provisionTestVenue(
  db: Database,
  { admin, ...overrides }: VenueOverrides,
): Promise<VenueResult> {
  const request: VenueRequest = {
    country: "ES",
    legalName: "Deli Test SL",
    name: "Main room",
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
    correctiveSeriesCode: "R",
    ...overrides,
    admin: {
      displayName: "Administrator",
      email: "owner@example.test",
      ...admin,
    },
  };
  return applyHistoricalTestVenue(planVenue(request, ALL_MODULES), { db, modules: ALL_MODULES });
}

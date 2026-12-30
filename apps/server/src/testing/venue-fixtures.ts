import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { applyHistoricalTestVenue as applyVenue } from "@waitron/provisioning/testing/allocated-venue";
import { sql } from "drizzle-orm";
import { withTransaction, type Database } from "@waitron/db";
import { assignMenuToVenue, createMenu, createCategory, createProduct } from "@waitron/menu";
import { startManagementSession } from "@waitron/identity";
import { planVenue } from "@waitron/provisioning";
import type { VenueRequest, VenueResult } from "@waitron/provisioning";
import { jobOrigin, nodeId as brandNodeId, seriesId as brandSeriesId } from "@waitron/shared";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { ALL_MODULES } from "../modules.js";
import type { OriginConfig } from "../trading-context.js";
import { nifWithControlLetter } from "@waitron/fiscal-verifactu/src/testing/seed.js";
import { fixturePasswordHash, fixturePinHash } from "./known-secret-hashes.js";

// Shared venue provisioning, extracted so the suites that need it stand up one fixture rather than
// each keeping a copy.

const LOCALE = "es-ES";

export interface Venue {
  seriesId: ReturnType<typeof brandSeriesId>;
  /** Orders a test opens directly come from the dashboard, so no device is seeded for them. */
  cfg: OriginConfig;
  /** The venue's provisioned default kitchen station — where `placeOrder` fires items, and the
   *  station the KDS device below binds to. */
  defaultStationId: string;
  coffeeId: string;
  waterId: string;
  /** A live MANAGEMENT session cookie for a `manager` (holds `hardware.manage`). */
  managerCookie: string;
  managerId: string;
  /** A live MANAGEMENT session cookie for a `staff` person (holds none of the management
   * permissions the gates check). */
  staffCookie: string;
}

function tillConfigFromVenue(venue: VenueResult): OriginConfig {
  return {
    origin: jobOrigin("dashboard"),
    nodeId: brandNodeId(venue.nodeId),
    locale: LOCALE,
    simplifiedInvoiceLimit: null,
    // ticket_then_pay so `placeOrder` FIRES the lines to the kitchen (open → placed) without filing a
    // fiscal doc — the lightest fire path that puts real ticket items on the station queue.
  };
}

let nifCounter = 0;
function nextNif(): string {
  nifCounter += 1;
  return nifWithControlLetter(74_000_000 + nifCounter);
}

/**
 * A provisioned venue in `ticket_then_pay`, a two-product menu, and a manager and a staff
 * management session.
 */
export async function setupVenue(
  db: Database,
  {
    nodeId,
    staffLanguage,
    apply = applyVenue,
  }: {
    nodeId?: string;
    staffLanguage?: VenueRequest["staffLanguage"];
    apply?: typeof applyVenue;
  } = {},
): Promise<Venue & { taxId: string }> {
  const taxId = nextNif();
  const venue = await apply(
    planVenue(
      {
        country: "ES",
        taxId,
        legalName: "Deli Test SL",
        name: "Main room",
        fiscalTerritory: "ES-common",
        invoiceLocales: [LOCALE],
        ...(staffLanguage === undefined ? {} : { staffLanguage }),
        addressLine1: "1 High Street",
        addressLine2: null,
        postalCode: "28013",
        city: "Madrid",
        province: "Madrid",
        timeZone: "Europe/Madrid",
        dayCutover: "05:00",
        seriesCode: "A",
        correctiveSeriesCode: "R",
        admin: {
          displayName: "Administrator",
          firstNames: "Test",
          lastNames: "Operator",
          pinHash: fixturePinHash("1234"),
          passwordHash: fixturePasswordHash("dashPass123"),
          email: "owner@example.test",
        },
      },
      ALL_MODULES,
    ),
    { db, modules: ALL_MODULES, initialNodeId: nodeId },
  );

  const cfg = tillConfigFromVenue(venue);

  const seeded = await withTransaction(db, async (tx) => {
    await tx.execute(
      sql`update departments set operation_description = ${"Venta en establecimiento"} where is_default = 1`,
    );
    const cat = await createMenu(tx, { name: `Delicatessen ${venue.nodeId}` });
    const drinks = await createCategory(tx, { name: "Drinks" });
    const coffee = await createProduct(tx, {
      categoryId: drinks.id,
      name: "Coffee",
      pricingUnit: "each",
      unitPrice: "1.50",
    });
    const water = await createProduct(tx, {
      categoryId: drinks.id,
      name: "Water",
      pricingUnit: "each",
      unitPrice: "2.00",
    });
    await assignMenuToVenue(tx, cat.id);

    const [mgr] = await seedPersons(tx, {
      displayName: "The Manager",
      pinHash: fixturePinHash("1234"),
      role: "manager",
    });
    const [stf] = await seedPersons(tx, {
      displayName: "The Clerk",
      pinHash: fixturePinHash("1234"),
      role: "staff",
    });
    const managerSession = await startManagementSession(tx, {
      method: "password",
      personId: mgr!.id,
    });
    const staffSession = await startManagementSession(tx, {
      method: "password",
      personId: stf!.id,
    });
    return {
      coffeeId: coffee.id,
      waterId: water.id,
      managerId: mgr!.id,
      managerSid: managerSession.token,
      staffSid: staffSession.token,
    };
  });

  const { rows } = await db.execute<{ id: string }>(sql`
    select id from kitchen_stations where is_default and active`);

  return {
    taxId,
    cfg,
    seriesId: brandSeriesId(venue.seriesIds[0]!),
    defaultStationId: rows[0]!.id,
    coffeeId: seeded.coffeeId,
    waterId: seeded.waterId,
    managerId: seeded.managerId,
    managerCookie: `${MANAGEMENT_COOKIE}=${seeded.managerSid}`,
    staffCookie: `${MANAGEMENT_COOKIE}=${seeded.staffSid}`,
  };
}

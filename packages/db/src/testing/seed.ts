import { nextInvoiceNumberOf } from "../allocate-number.js";
import { withFoldedPersonKeys } from "../schema/identity/fold.js";
import type { DepartmentReceiptConfig, ReceiptLogoRasters } from "@waitron/shared";
import { mediaImages, mediaBlobs } from "../schema/media/images.js";
import { withPrinter } from "../station-printer-list.js";
import { parties } from "../schema/parties.js";
import { partyAllergyGuests } from "../schema/venue-service/party-allergy.js";
import { persons } from "../schema/identity/persons.js";
import { and, asc, eq, getTableColumns, isNotNull, isNull, ne, sql } from "drizzle-orm";
import { deviceId as brandDeviceId, nodeId as brandNodeId } from "@waitron/shared";
import type { DeviceId, NodeId } from "@waitron/shared";
import type { Database, Transaction } from "../client.js";
import { departments } from "../schema/venue-service/service.js";
import { floorZones } from "../schema/floor-zones.js";
import { deviceFormFactorEnum, deviceProfiles } from "../schema/device-profiles.js";
import { devices } from "../schema/devices.js";
import { kitchenStations } from "../schema/kitchen-stations.js";
import { nodes } from "../schema/nodes.js";
import { printers } from "../schema/printers.js";
import { sales, tenders } from "../schema/sales.js";
import { invoiceSeries } from "../schema/series.js";
import { refunds } from "../schema/refunds.js";
import { workingOrders } from "../schema/orders.js";
import { newId, nowIso } from "../schema/columns.js";
import { settings } from "../schema/settings.js";
import {
  BUSINESS_DAY_SETTINGS,
  VENUE_SETTINGS,
  FIRST_DAY_START,
  type VenueSettings,
} from "../venue-settings.js";
import { readSettings, saveSettings } from "../settings.js";
import { dayCutoverChanges } from "../schema/day-cutover-changes.js";
import { menuItems } from "../schema/menu/menu.js";
import { menus, products } from "../schema/menus.js";
import { productTakeawayVatRates } from "../schema/menu/product-takeaway-vat-rates.js";
import { createVenueSettings, saveVenueFields, readVenueSettings, type Venue } from "../venue.js";

import { deviceProfileAdmissionRoles } from "../schema/identity/profile-admission.js";
import { staffRoles } from "../schema/identity/staff-roles.js";

export const FIXTURE_JOB_ROLE = "Fixture team";
export async function ensureFixtureJobRole(db: Database | Transaction): Promise<string> {
  const [existing] = await db
    .select({ id: staffRoles.id })
    .from(staffRoles)
    .where(and(eq(staffRoles.name, FIXTURE_JOB_ROLE), isNull(staffRoles.hiddenAt)));
  if (existing) return existing.id;
  const [created] = await db
    .insert(staffRoles)
    .values({ name: FIXTURE_JOB_ROLE })
    .returning({ id: staffRoles.id });
  return created!.id;
}

export async function seedVenueSettings(
  db: Database | Transaction,
  overrides: Partial<VenueSettings> = {},
): Promise<void> {
  const [row] = await db
    .select({ module: settings.module })
    .from(settings)
    .where(eq(settings.module, "venue"));
  if (row === undefined) {
    await createVenueSettings(
      db,
      {
        cloudVenueId: null,
        streamId: null,
        name: "Test venue",
        fiscalTerritory: "ES-common",
        invoiceLocales: ["es"],
        contentLanguages: null,
        defaultContentLanguage: null,
        holidayArea: null,
        bankAccount: null,
        privacyNoticeUrl: null,
        privacyEmail: null,
        addressLine1: null,
        addressLine2: null,
        postalCode: null,
        city: null,
        province: null,
        staffLanguage: null,
        ...overrides,
      },
      null,
    );
  } else {
    await saveVenueFields(db, overrides, null);
  }
}

// The taxpayer row is a singleton keyed on id = 1, so a suite has at most one NIF in play and a
// second seed is a no-op. The counter survives because other fixtures still mint their own NIFs for
// rows that are not the taxpayer (a restore's recorded identity, for one), and because a suite that
// truncates `taxpayer` between tests re-seeds a row whose NIF need not repeat.
let nifCounter = 0;

/** Returns a NIF unused so far in this test run. */
export function freshNif(): string {
  nifCounter += 1;
  return `${String(40_000_000 + nifCounter).padStart(8, "0")}K`;
}

/**
 * Makes sure the database's ONE taxpayer row exists. Idempotent: `taxpayer.id` is pinned to 1 by its
 * primary key and `taxpayer_singleton_ck`, so a second call adds nothing and returns nothing to
 * scope a query by.
 */
export async function seedTaxpayer(db: Database | Transaction): Promise<void> {
  // Plain SQL: upgrade tests seed a database migrated only to an earlier point, where today's
  // columns do not exist yet.
  await db.run(sql`insert into taxpayer (id, country, tax_id, legal_name, created_at)
    values (1, 'ES', ${freshNif()}, 'Test SL', ${nowIso()})
    on conflict (id) do nothing`);
}

/** Writes the taxpayer row ({@link seedTaxpayer}) and the one venue; refuses a second venue. */
export async function seedVenue(
  db: Database | Transaction,
  overrides: Partial<Venue> & { defaultMenuId?: string | null } = {},
): Promise<void> {
  const existing = await readSettings(db, VENUE_SETTINGS);
  if (existing.revision > 0) throw new Error("seedVenue: a venue document already exists");
  await seedTaxpayer(db);
  const {
    defaultMenuId,
    invoiceLocales,
    name,
    addressLine1,
    addressLine2,
    postalCode,
    city,
    province,
    timeZone,
    dayCutover,
    fiscalTerritory,
  } = overrides;
  if (defaultMenuId !== undefined) {
    await db.update(menus).set({ isDefault: false }).where(eq(menus.isDefault, true));
    if (defaultMenuId !== null)
      await db.update(menus).set({ isDefault: true }).where(eq(menus.id, defaultMenuId));
  }
  const doc: Partial<VenueSettings> = {};
  for (const [key, value] of Object.entries({
    name,
    invoiceLocales,
    addressLine1,
    addressLine2,
    postalCode,
    city,
    province,
    fiscalTerritory,
  }))
    if (value !== undefined) Object.assign(doc, { [key]: value });
  await seedVenueSettings(db, doc);
  await seedBusinessDay(db, { timeZone, dayCutover });
}

export async function seedNode(db: Database | Transaction): Promise<NodeId> {
  const [row] = await db.insert(nodes).values({ name: "Test node" }).returning({ id: nodes.id });
  return brandNodeId(row!.id);
}

/** Writes one takeaway rate row per product, in basis points; by default its first, undated row. */
export async function seedTakeawayVatRate(
  db: Database | Transaction,
  productIds: string | readonly string[],
  opts: { rate?: number; startsOn?: string | null } = {},
): Promise<void> {
  const { rate = 1000, startsOn = null } = opts;
  await db
    .insert(productTakeawayVatRates)
    .values([productIds].flat().map((productId) => ({ productId, startsOn, rate })));
}

export async function seedMenuItem(db: Database | Transaction, id?: string): Promise<string> {
  const [menu] = await db.insert(menus).values({ name: "Test menu" }).returning({ id: menus.id });
  const [product] = await db
    .insert(products)
    .values({ name: "Test product", unitPrice: 100 })
    .returning({ id: products.id });
  await seedTakeawayVatRate(db, product!.id);
  const [item] = await db
    .insert(menuItems)
    .values({ id, menuId: menu!.id, productId: product!.id })
    .returning({ id: menuItems.id });
  return item!.id;
}

/** Seeds one kitchen station; defaults to the default station. */
export async function seedKitchenStation(
  db: Database | Transaction,
  opts: { name?: string; isDefault?: boolean } = {},
): Promise<string> {
  const { name = "Cocina", isDefault = true } = opts;
  const [row] = await db
    .insert(kitchenStations)
    .values({ name, isDefault })
    .returning({ id: kitchenStations.id });
  return row!.id;
}

export type DeviceProfileInsert = typeof deviceProfiles.$inferInsert & {
  admitted?: readonly string[];
};
export async function seedDeviceProfiles(
  db: Database | Transaction,
  values: DeviceProfileInsert | readonly DeviceProfileInsert[],
): Promise<(typeof deviceProfiles.$inferSelect)[]> {
  const seeds = [values].flat();
  const rows = await db
    .insert(deviceProfiles)
    .values(
      seeds.map((seed) => {
        const row = { ...seed };
        delete row.admitted;
        return row;
      }),
    )
    .returning();
  const fixtureRole = seeds.some((seed) => seed.admitted === undefined)
    ? await ensureFixtureJobRole(db)
    : null;
  const admissions = rows.flatMap((row, i) =>
    (seeds[i]!.admitted ?? [fixtureRole!]).map((staffRoleId) => ({
      deviceProfileId: row.id,
      staffRoleId,
    })),
  );
  if (admissions.length > 0) await db.insert(deviceProfileAdmissionRoles).values(admissions);
  return rows;
}

let deviceCounter = 0;

/** Pairs one active device on `profileId` or on a new
 * profile of `formFactor` (POS by default). */
export async function seedDevice(
  db: Database | Transaction,
  opts: {
    label?: string;
    formFactor?: Exclude<(typeof deviceFormFactorEnum.enumValues)[number], "kds">;
    capabilities?: string[];
    profileId?: string;
  } = {},
): Promise<{ deviceId: DeviceId; profileId: string }> {
  await readVenueSettings(db);
  deviceCounter += 1;
  const label = opts.label ?? `Device ${deviceCounter}`;
  const profileId =
    opts.profileId ??
    (
      await seedDeviceProfiles(db, {
        name: `Profile ${deviceCounter}`,
        formFactor: opts.formFactor ?? "pos",
        capabilities: opts.capabilities ?? [],
      })
    )[0]!.id;
  const [row] = await db
    .insert(devices)
    .values({
      deviceProfileId: profileId,
      label,
      tokenHash: "seeded",
    })
    .returning({ id: devices.id });
  return { deviceId: brandDeviceId(row!.id), profileId };
}

/** Seeds one working order; calls with omitted numbers must run in turn. */
export async function seedWorkingOrder(
  db: Database | Transaction,
  values: Partial<typeof workingOrders.$inferInsert> = {},
): Promise<typeof workingOrders.$inferSelect> {
  const orderNumber =
    values.orderNumber ??
    (
      await db
        .select({ next: sql<number>`coalesce(max(${workingOrders.orderNumber}), 0) + 1` })
        .from(workingOrders)
    )[0]!.next;
  const [row] = await db
    .insert(workingOrders)
    .values({
      source: "dashboard",
      dining: "eat_in",
      ...values,
      orderNumber,
    })
    .returning();
  return row!;
}

export async function seedBusinessDay(
  db: Database | Transaction,
  overrides: { timeZone?: string; dayCutover?: string } = {},
): Promise<void> {
  const current = await readSettings(db, BUSINESS_DAY_SETTINGS);
  if (current.revision === 0 || overrides.timeZone !== undefined) {
    await saveSettings(db, BUSINESS_DAY_SETTINGS, {
      doc: {
        ...current.doc,
        ...(overrides.timeZone === undefined ? {} : { timeZone: overrides.timeZone }),
      },
      expectedRevision: current.revision,
      personId: null,
    });
  }
  const value = overrides.dayCutover ?? "06:00:00";
  const stored = value.length === 5 ? `${value}:00` : value;
  if (overrides.dayCutover !== undefined) {
    await db
      .delete(dayCutoverChanges)
      .where(
        and(
          eq(dayCutoverChanges.effectiveBusinessDay, FIRST_DAY_START),
          ne(dayCutoverChanges.dayCutover, stored),
        ),
      );
  }
  await db
    .insert(dayCutoverChanges)
    .values({
      effectiveBusinessDay: FIRST_DAY_START,
      dayCutover: stored,
    })
    .onConflictDoNothing({ target: dayCutoverChanges.effectiveBusinessDay });
}

export async function seedZone(
  db: Database | Transaction,
  input: {
    id?: string;
    name: string;
    displayOrder?: number;
    active?: boolean;
    departmentId?: string;
    isCounterDefault?: boolean;
  },
): Promise<{ id: string; departmentId: string }> {
  let departmentId = input.departmentId;
  if (departmentId === undefined) {
    const [active] = await db
      .select({ id: departments.id })
      .from(departments)
      .where(eq(departments.active, true))
      .orderBy(asc(departments.createdAt))
      .limit(1);
    departmentId = active?.id;
    if (departmentId === undefined) {
      const [existingDefault] = await db
        .select({ id: departments.id })
        .from(departments)
        .where(eq(departments.isDefault, true))
        .limit(1);
      const [created] = await db
        .insert(departments)
        .values({
          name: "Test floor department",
          tradingName: "Test floor department",
          isDefault: existingDefault === undefined,
        })
        .returning({ id: departments.id });
      departmentId = created!.id;
    }
  }
  const [zone] = await db
    .insert(floorZones)
    .values({ ...input, departmentId })
    .returning({ id: floorZones.id, departmentId: floorZones.departmentId });
  return zone!;
}

export async function seedPerson(
  db: Database | Transaction,
  input: { id?: string; displayName?: string } = {},
): Promise<string> {
  const id = input.id ?? newId();
  await db
    .insert(persons)
    .values(withFoldedPersonKeys({ id, displayName: input.displayName ?? "Test person" }))
    .onConflictDoNothing({ target: persons.id });
  return id;
}

export const seriesWithNextNumber = {
  ...getTableColumns(invoiceSeries),
  nextNumber: nextInvoiceNumberOf(invoiceSeries.id),
};

export async function seedInvoiceNumber(
  db: Database | Transaction,
  { nodeId, seriesId }: { nodeId: string; seriesId: string },
  invoiceNumber: number,
) {
  await db.insert(sales).values({
    nodeId,
    seriesId,
    source: "operator_script",
    invoiceNumber,
    issuedAt: "2026-10-16T09:00:00.000Z",
    issuedOffsetMinutes: 0,
    total: 1000,
    vatBreakdown: [],
    locale: "en",
    invoiceLocales: ["en"],
    fiscalBackend: "none",
    fiscalState: "not_applicable",
  });
}

/** Gives each live series of the selected node a final numbered sale for a history fixture. */
export async function advanceSeriesTo(
  db: Database | Transaction,
  nodeId: string,
  nextNumber: number,
) {
  const live = await db
    .select({ nodeId: invoiceSeries.nodeId, seriesId: invoiceSeries.id })
    .from(invoiceSeries)
    .where(and(eq(invoiceSeries.nodeId, nodeId), isNull(invoiceSeries.retiredAt)));
  for (const series of live) await seedInvoiceNumber(db, series, nextNumber - 1);
}

export async function seedCashSale(db: Database | Transaction) {
  const nodeId = await seedNode(db);
  const [series] = await db
    .insert(invoiceSeries)
    .values({ nodeId, code: "R", purpose: "standard" })
    .returning();
  const at = "2026-10-16T09:00:00.000Z";
  const [sale] = await db
    .insert(sales)
    .values({
      source: "operator_script",
      nodeId,
      seriesId: series!.id,
      invoiceNumber: 1,
      issuedAt: at,
      issuedOffsetMinutes: 0,
      total: 1000,
      vatBreakdown: [],
      locale: "en",
      invoiceLocales: ["en"],
      fiscalBackend: "none",
      fiscalState: "not_applicable",
    })
    .returning({ id: sales.id });
  const saleId = sale!.id;
  const [tender] = await db
    .insert(tenders)
    .values({ saleId, method: "cash", amount: 1000, settledAt: at })
    .returning({ id: tenders.id });
  return { saleId, tenderId: tender!.id, nodeId };
}

export async function seedCompletedCashRefund(
  db: Database | Transaction,
  input: {
    saleId: string;
    tenderId: string;
    nodeId: string;
    personId: string;
    appliedAmount?: number;
  },
): Promise<string> {
  const { saleId, tenderId, nodeId, personId } = input;
  const [refund] = await db
    .insert(refunds)
    .values({
      saleId,
      tenderId,
      nodeId,
      submissionId: newId(),
      fingerprint: "cash refund",
      appliedAmount: input.appliedAmount ?? 200,
      reason: "Goodwill",
      authorizedBy: personId,
      requestedBy: personId,
      source: "operator_script",
      method: "cash",
      state: "completed",
      completedAt: "2026-10-16T10:00:00.000Z",
    })
    .returning({ id: refunds.id });
  return refund!.id;
}

export async function seedActivityActor(db: Database | Transaction) {
  const personId = await seedPerson(db, { id: "test-activity-person", displayName: "Today actor" });
  return { personId, deviceId: null, authorizedBy: personId };
}

export async function clearPartyAllergyForTest(
  db: Database | Transaction,
  partyId: string,
): Promise<void> {
  await db.delete(partyAllergyGuests).where(eq(partyAllergyGuests.partyId, partyId));
  await db
    .update(parties)
    .set({
      allergyAnswer: null,
      allergyAnsweredByCustomer: false,
      allergyAnsweredBy: null,
      allergyAnsweredAt: null,
    })
    .where(eq(parties.id, partyId));
}

export async function attachStationPrinterForTest(
  tx: Database | Transaction,
  stationId: string,
  printerId: string,
): Promise<void> {
  const [station] = await tx
    .select({ printerIds: kitchenStations.printerIds })
    .from(kitchenStations)
    .where(eq(kitchenStations.id, stationId));
  await tx
    .update(kitchenStations)
    .set({ printerIds: withPrinter(station!.printerIds, printerId) })
    .where(eq(kitchenStations.id, stationId));
}

export async function seedDepartmentReceipt(
  db: Database | Transaction,
  departmentId: string,
  receipt: DepartmentReceiptConfig,
  logoRasters: ReceiptLogoRasters | null = null,
): Promise<void> {
  const { logo, operationDescription, ...receiptText } = receipt;
  let receiptLogoImageId: string | null = null;
  if (logo !== undefined) {
    const [image] = await db
      .select({ id: mediaImages.id })
      .from(mediaImages)
      .where(eq(mediaImages.filename, logo));
    if (!image) throw new Error(`Receipt logo image not found: ${logo}`);
    receiptLogoImageId = image.id;
  }
  await db
    .update(departments)
    .set({
      operationDescription: operationDescription ?? null,
      receiptText,
      receiptLogoImageId,
      receiptLogoRasters: logoRasters,
      receiptUpdatedAt: nowIso(),
    })
    .where(eq(departments.id, departmentId));
}

/** Metadata-only fixtures need a referenced blob, without claiming its empty bytes are a picture. */
export async function seedPhotoMetadata(
  db: Database | Transaction,
  image: Omit<typeof mediaImages.$inferInsert, "originalHash" | "width" | "height">,
): Promise<void> {
  const hash = image.filename.slice(0, 64);
  await db
    .insert(mediaBlobs)
    .values({
      hash,
      format: image.filename.slice(65) as "jpg" | "png" | "webp",
      bytes: new Uint8Array(),
    })
    .onConflictDoNothing({ target: mediaBlobs.hash });
  await db
    .insert(mediaImages)
    .values({ ...image, originalHash: hash, width: 1, height: 1 })
    .onConflictDoNothing({ target: mediaImages.filename });
}

export async function holdPrinterForTest(
  db: Database | Transaction,
  printerId: string,
  deviceId: string,
): Promise<void> {
  await db
    .update(printers)
    .set({ heldByDeviceId: deviceId, heldAt: nowIso() })
    .where(eq(printers.id, printerId));
}

export function readPrinterHoldsForTest(db: Database | Transaction) {
  return db
    .select({ printerId: printers.id, deviceId: printers.heldByDeviceId, heldAt: printers.heldAt })
    .from(printers)
    .where(isNotNull(printers.heldByDeviceId))
    .orderBy(asc(printers.id));
}

/** Occupy the selected number during insertion so SQLite itself refuses the duplicate. */
export async function withInvoiceNumberCollision<T>(db: Database, issue: () => Promise<T>) {
  await db.execute(sql`
    create trigger invoice_number_collision before insert on sales
    when new.id <> 'invoice-number-collision-decoy'
    begin
      insert into sales (
        id, source, series_id, node_id, invoice_number, issued_at, issued_offset_minutes,
        total, vat_breakdown, locale, invoice_locales, fiscal_backend, fiscal_state
      ) values (
        'invoice-number-collision-decoy', 'operator_script', new.series_id, new.node_id,
        new.invoice_number, new.issued_at, new.issued_offset_minutes, 100,
        new.vat_breakdown, new.locale, new.invoice_locales, 'none', 'not_applicable'
      );
    end
  `);
  try {
    return await issue();
  } finally {
    await db.execute(sql`drop trigger invoice_number_collision`);
  }
}

/** Lets a corruption fixture supply a series state the write path would refuse. */
export async function withInvoiceSeriesGuardDropped(
  db: Database | Transaction,
  change: () => unknown,
): Promise<void> {
  const [trigger] = db.all<{ sql: string }>(sql`
    select sql from sqlite_schema where type = 'trigger' and name = 'invoice_series_guard_update'
  `);
  await db.run(sql`drop trigger invoice_series_guard_update`);
  try {
    await change();
  } finally {
    await db.run(sql.raw(trigger!.sql));
  }
}

/**
 * The reason a fixture's corrective carries when it names none: "other" on a replacement,
 * "article_80" on any other corrective, null on a sale that corrects nothing.
 */
export function correctionReasonFor(values: {
  correctsSaleId?: unknown;
  replacesOriginal?: unknown;
}): "article_80" | "other" | null {
  if (values.correctsSaleId === undefined || values.correctsSaleId === null) return null;
  return values.replacesOriginal === true ? "other" : "article_80";
}
